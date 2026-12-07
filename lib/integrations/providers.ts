import "server-only";
import {
  fetchMailboxDelta,
  type SyncState,
  type DeltaResult,
} from "./provider-delta";
export type Provider = "google" | "microsoft";
export function isProvider(value: unknown): value is Provider {
  return value === "google" || value === "microsoft";
}
export function providerConfig(provider: Provider) {
  const google = provider === "google",
    prefix = google ? "GOOGLE" : "MICROSOFT";
  const clientId = process.env[`${prefix}_CLIENT_ID`],
    clientSecret = process.env[`${prefix}_CLIENT_SECRET`],
    origin = process.env.NEXT_PUBLIC_SITE_URL;
  if (!clientId || !clientSecret || !origin || !process.env.CRM_ENCRYPTION_KEY)
    throw Error("Provider not configured");
  return {
    clientId,
    clientSecret,
    redirectUri: `${origin.replace(/\/$/, "")}/api/integrations/${provider}/callback`,
    authorize: google
      ? "https://accounts.google.com/o/oauth2/v2/auth"
      : "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    token: google
      ? "https://oauth2.googleapis.com/token"
      : "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scope: google
      ? // Calendar only. Reading Gmail needs gmail.metadata, a restricted scope
        // whose verification requires a paid yearly CASA assessment, so Gmail
        // users log mail by BCC instead (lib/db/bcc-logging.ts). Outlook's
        // Mail.ReadBasic has no such review, so Microsoft keeps inbox sync.
        "https://www.googleapis.com/auth/calendar.readonly"
      : "offline_access https://graph.microsoft.com/Mail.ReadBasic https://graph.microsoft.com/Calendars.ReadBasic",
  };
}
export function providerConfigured(provider: Provider) {
  try {
    providerConfig(provider);
    return true;
  } catch {
    return false;
  }
}
export async function exchange(
  provider: Provider,
  fields: Record<string, string>,
) {
  const c = providerConfig(provider);
  const response = await fetch(c.token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      redirect_uri: c.redirectUri,
      ...fields,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("Provider authorization failed");
  const data = (await response.json()) as {
    access_token: string;
    refresh_token?: string;
    scope?: string;
    expires_in: number;
  };
  if (!data.access_token) throw Error("Missing access token");
  return data;
}
export type RemoteItem = {
  externalId: string;
  kind: "email" | "meeting";
  subject: string;
  sender: string;
  occurredAt: string;
  etag?: string;
  endsAt?: string;
};
async function providerGet<T>(url: string, token: string, signal: AbortSignal) {
  // Graph continuation links come from provider responses but are still checked
  // before attaching a bearer token, preventing accidental token disclosure.
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" ||
    ![
      "gmail.googleapis.com",
      "www.googleapis.com",
      "graph.microsoft.com",
    ].includes(parsed.hostname)
  )
    throw Error("Unexpected provider URL");
  const r = await fetch(url, {
    redirect: "error",
    headers: {
      Authorization: `Bearer ${token}`,
      Prefer: 'outlook.timezone="UTC"',
    },
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (!r.ok) throw Error("Mailbox request failed");
  return (await r.json()) as T;
}
export async function fetchMailbox(
  provider: Provider,
  token: string,
  mailCursor: string | null = null,
  calendarCursor: string | null = null,
  signal: AbortSignal = AbortSignal.timeout(45000),
  state?: SyncState,
) {
  if (state) return fetchMailboxDelta(provider, token, state, signal);
  const get = <T>(url: string, token: string) =>
    providerGet<T>(url, token, signal);
  const items: RemoteItem[] = [];
  const delta: Pick<DeltaResult, "state" | "removed" | "sweep"> = {
    state: {},
    removed: [],
    sweep: [],
  };
  if (provider === "google") {
    const calendar = new URL(
      calendarCursor ??
        "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    );
    calendar.searchParams.set("maxResults", "25");
    calendar.searchParams.set("singleEvents", "true");
    calendar.searchParams.set("orderBy", "startTime");
    if (!calendarCursor)
      calendar.searchParams.set(
        "timeMin",
        new Date(Date.now() - 30 * 86400000).toISOString(),
      );
    const events = await get<{
      items?: {
        id: string;
        summary?: string;
        status?: string;
        etag?: string;
        end?: { dateTime?: string; date?: string };
        organizer?: { email?: string };
        start?: { dateTime?: string; date?: string };
      }[];
      nextPageToken?: string;
    }>(calendar.href, token);
    for (const e of events.items ?? [])
      if (e.status !== "cancelled" && e.start)
        items.push({
          externalId: e.id,
          kind: "meeting",
          subject: e.summary ?? "Meeting",
          sender: e.organizer?.email ?? "",
          occurredAt: e.start.dateTime ?? `${e.start.date}T00:00:00Z`,
          etag: e.etag,
          endsAt:
            e.end?.dateTime ??
            (e.end?.date ? `${e.end.date}T00:00:00Z` : undefined),
        });
    return {
      ...delta,
      items,
      mailCursor: null,
      calendarCursor: events.nextPageToken
        ? (() => {
            calendar.searchParams.set("pageToken", events.nextPageToken!);
            return calendar.href;
          })()
        : null,
    };
  }
  const messages = await get<{
    value: {
      id: string;
      subject?: string;
      from?: { emailAddress?: { address?: string } };
      receivedDateTime: string;
    }[];
    "@odata.nextLink"?: string;
  }>(
    mailCursor ??
      "https://graph.microsoft.com/v1.0/me/messages?$top=25&$select=id,subject,from,receivedDateTime&$orderby=receivedDateTime%20desc",
    token,
  );
  for (const m of messages.value)
    items.push({
      externalId: m.id,
      kind: "email",
      subject: m.subject ?? "",
      sender: m.from?.emailAddress?.address ?? "",
      occurredAt: m.receivedDateTime,
    });
  const url = new URL("https://graph.microsoft.com/v1.0/me/calendarView");
  url.searchParams.set(
    "startDateTime",
    new Date(Date.now() - 30 * 86400000).toISOString(),
  );
  url.searchParams.set(
    "endDateTime",
    new Date(Date.now() + 90 * 86400000).toISOString(),
  );
  url.searchParams.set("$top", "25");
  url.searchParams.set("$select", "id,subject,organizer,start,end,isCancelled");
  const events = await get<{
    value: {
      id: string;
      subject?: string;
      organizer?: { emailAddress?: { address?: string } };
      start: { dateTime: string };
      end?: { dateTime: string };
      "@odata.etag"?: string;
      isCancelled?: boolean;
    }[];
    "@odata.nextLink"?: string;
  }>(calendarCursor ?? url.href, token);
  for (const e of events.value)
    if (!e.isCancelled)
      items.push({
        externalId: e.id,
        kind: "meeting",
        subject: e.subject ?? "Meeting",
        sender: e.organizer?.emailAddress?.address ?? "",
        etag: e["@odata.etag"],
        endsAt: e.end?.dateTime
          ? e.end.dateTime.endsWith("Z")
            ? e.end.dateTime
            : `${e.end.dateTime}Z`
          : undefined,
        occurredAt: e.start.dateTime.endsWith("Z")
          ? e.start.dateTime
          : `${e.start.dateTime}Z`,
      });
  return {
    ...delta,
    items,
    mailCursor: messages["@odata.nextLink"] ?? null,
    calendarCursor: events["@odata.nextLink"] ?? null,
  };
}
