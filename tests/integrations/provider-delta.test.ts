import { afterEach, expect, it, vi } from "vitest";
import {
  fetchMailboxDelta,
  type SyncState,
} from "@/lib/integrations/provider-delta";
afterEach(() => vi.unstubAllGlobals());
const microsoftState: SyncState = {
  mail: {
    generation: "m",
    full: false,
    anchor:
      "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta?$deltatoken=m",
  },
  calendar: {
    generation: "c",
    full: false,
    anchor:
      "https://graph.microsoft.com/v1.0/me/calendarView/delta?$deltatoken=c",
    end: "2099-01-01T00:00:00Z",
  },
};
it("keeps Graph tombstones and continuation links without prematurely sweeping", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.includes("mailFolders")
        ? Response.json({
            value: [{ id: "gone", "@removed": { reason: "deleted" } }],
            "@odata.nextLink":
              "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta?$skiptoken=next",
          })
        : Response.json({
            value: [],
            "@odata.deltaLink": microsoftState.calendar!.anchor,
          }),
    ),
  );
  const result = await fetchMailboxDelta("microsoft", "secret", microsoftState);
  expect(result.removed).toEqual([{ kind: "email", externalId: "gone" }]);
  expect(result.state.mail?.cursor).toContain("skiptoken=next");
  expect(result.sweep).toEqual([]);
  expect(microsoftState.mail?.cursor).toBeUndefined();
});
it("rejects a foreign cursor before attaching the access token", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(
    fetchMailboxDelta("microsoft", "secret", {
      ...microsoftState,
      mail: { generation: "m", full: false, anchor: "https://evil.test/steal" },
    }),
  ).rejects.toThrow("Unexpected provider cursor");
  expect(fetch).not.toHaveBeenCalled();
});
it("resets expired cursors without deleting existing previews", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.includes("mailFolders")
        ? new Response("", { status: 410 })
        : Response.json({
            value: [],
            "@odata.deltaLink": microsoftState.calendar!.anchor,
          }),
    ),
  );
  const result = await fetchMailboxDelta("microsoft", "secret", microsoftState);
  expect(result.state.mail?.full).toBe(true);
  expect(result.state.mail?.anchor).toBeUndefined();
  expect(result.sweep).toEqual([]);
});
// Gmail inbox reading was removed with the restricted gmail.metadata scope;
// Gmail users log mail by BCC (lib/db/email-log.ts). A Google sync must touch
// the Calendar API only, and drop any mail stream an older connection left.
it("never calls the Gmail API and drops a leftover Gmail mail stream", async () => {
  const fetch = vi.fn(async (url: string) => {
    if (url.includes("gmail.googleapis.com")) throw Error("Gmail was called");
    return Response.json({
      items: [{ id: "cancelled", status: "cancelled" }],
      nextSyncToken: "calendar-new",
    });
  });
  vi.stubGlobal("fetch", fetch);
  const result = await fetchMailboxDelta("google", "secret", {
    mail: { generation: "m", full: false, anchor: "10" },
    calendar: { generation: "c", full: false, anchor: "calendar-old" },
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toContain("www.googleapis.com/calendar");
  expect(result.state.mail).toBeUndefined();
  expect(result.removed.map((r) => r.externalId)).toEqual(["cancelled"]);
  expect(result.state.calendar?.anchor).toBe("calendar-new");
});
