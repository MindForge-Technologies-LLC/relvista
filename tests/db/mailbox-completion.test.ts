import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/integrations/providers", () => ({
  exchange: vi.fn(async () => ({
    access_token: "access",
    refresh_token: "rotated",
  })),
  fetchMailbox: vi.fn(async () => ({
    items: [
      {
        externalId: "email-1",
        kind: "email",
        subject: "Private conversation",
        sender: "buyer@example.test",
        occurredAt: "2025-01-01T12:00:00Z",
      },
    ],
    mailCursor: null,
    calendarCursor: null,
  })),
  providerConfig: vi.fn(() => ({
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    clientId: "example",
    redirectUri: "https://example.test/callback",
    scope: "metadata",
  })),
}));
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool, withOrg } from "@/lib/db/client";
import {
  setMailboxAutoSync,
  syncDueMailboxes,
} from "@/lib/integrations/mailbox-scheduler";
import { seal, unseal } from "@/lib/secrets";
import { exchange, fetchMailbox } from "@/lib/integrations/providers";
import {
  disconnectMailbox,
  finishConnection,
  shareMailboxItem,
  startConnection,
  syncMailbox,
} from "@/lib/integrations/mailboxes";
let org: number, user: number, other: number, company: number;
beforeEach(async () => {
  await truncateAll();
  vi.stubEnv("CRM_ENCRYPTION_KEY", "ab".repeat(32));
  vi.clearAllMocks();
  const [a] = await app<
    { org_id: string; user_id: string }[]
  >`SELECT * FROM app_signup('CRM','crm','rep@example.test','Rep')`;
  org = Number(a.org_id);
  user = Number(a.user_id);
  const [u] = await migrator<
    { id: string }[]
  >`INSERT INTO users(email,name) VALUES('colleague@example.test','Colleague') RETURNING id`;
  other = Number(u.id);
  await migrator`INSERT INTO memberships(org_id,user_id,role) VALUES(${org},${other},'admin')`;
  const [c] = await asOrg(
    org,
    (tx) =>
      tx<
        { id: string }[]
      >`INSERT INTO companies(org_id,name) VALUES(${org},'Account') RETURNING id`,
  );
  company = Number(c.id);
  await withOrg(
    org,
    async (tx) => {
      await tx.query(
        "INSERT INTO mailbox_connections(org_id,user_id,provider,credentials) VALUES($1,$2,'google',$3)",
        [org, user, await seal("original", `mailbox:${org}:${user}:google`)],
      );
    },
    user,
  );
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});
it("keeps previews private even from another workspace admin, sharing once explicitly", async () => {
  expect(await syncMailbox(org, user, "google")).toBe(1);
  expect(
    await withOrg(
      org,
      async (tx) => (await tx.query("SELECT id FROM mailbox_items")).rowCount,
      other,
    ),
  ).toBe(0);
  const item = await withOrg(
    org,
    async (tx) =>
      Number((await tx.query("SELECT id FROM mailbox_items")).rows[0].id),
    user,
  );
  expect((await shareMailboxItem(org, other, item, company, null)).ok).toBe(
    false,
  );
  expect((await shareMailboxItem(org, user, item, company, null)).ok).toBe(
    true,
  );
  expect((await shareMailboxItem(org, user, item, company, null)).ok).toBe(
    true,
  );
  expect(
    await asOrg(
      org,
      (tx) =>
        tx`SELECT id FROM activities WHERE subject='Private conversation'`,
    ),
  ).toHaveLength(1);
  await disconnectMailbox(org, user, "google");
  expect(
    await withOrg(
      org,
      async (tx) =>
        (await tx.query("SELECT id FROM mailbox_items WHERE subject<>''"))
          .rowCount,
      user,
    ),
  ).toBe(0);
});
it("retains rotated credentials when the provider metadata fetch fails", async () => {
  vi.mocked(fetchMailbox).mockRejectedValueOnce(Error("Unavailable"));
  await expect(syncMailbox(org, user, "google")).rejects.toThrow("retained");
  const value = await withOrg(
    org,
    async (tx) =>
      (await tx.query("SELECT credentials FROM mailbox_connections")).rows[0]
        .credentials,
    user,
  );
  expect(await unseal(value, `mailbox:${org}:${user}:google`)).toBe("rotated");
});
it("binds authorization state to the user and consumes it once", async () => {
  const url = new URL(await startConnection(org, user, "google"));
  const state = url.searchParams.get("state")!;
  await expect(
    finishConnection(org, other, "google", state, "code"),
  ).rejects.toThrow("Expired");
  expect(exchange).not.toHaveBeenCalled();
  await finishConnection(org, user, "google", state, "code");
  await expect(
    finishConnection(org, user, "google", state, "code"),
  ).rejects.toThrow("Expired");
  expect(exchange).toHaveBeenCalledTimes(1);
});

it("only polls opted-in mailboxes and does not double-claim them", async () => {
  const sync = vi.fn(async () => 1);
  expect(await syncDueMailboxes(org, sync)).toEqual({ synced: 0, failed: 0 });
  expect((await setMailboxAutoSync(org, other, "google", true)).ok).toBe(false);
  await setMailboxAutoSync(org, user, "google", true);
  const runs = await Promise.all([
    syncDueMailboxes(org, sync),
    syncDueMailboxes(org, sync),
  ]);
  expect(runs.reduce((sum, r) => sum + r.synced, 0)).toBe(1);
  expect(sync).toHaveBeenCalledTimes(1);
  expect(sync.mock.calls[0].slice(0, 3)).toEqual([org, user, "google"]);
});
it("backs off failed syncs and lets users disable polling", async () => {
  await setMailboxAutoSync(org, user, "google", true);
  const sync = vi.fn(async () => {
    throw Error("Provider unavailable");
  });
  expect(await syncDueMailboxes(org, sync)).toEqual({ synced: 0, failed: 1 });
  expect(await syncDueMailboxes(org, sync)).toEqual({ synced: 0, failed: 0 });
  const state = await withOrg(
    org,
    async (tx) =>
      (
        await tx.query(
          "SELECT sync_failures,sync_error,next_sync_at>now() AS delayed FROM mailbox_connections",
        )
      ).rows[0],
    user,
  );
  expect(state).toMatchObject({ sync_failures: 1, delayed: true });
  expect(state.sync_error).toContain("Reconnect".toLowerCase());
  await setMailboxAutoSync(org, user, "google", false);
  expect(await syncDueMailboxes(org, sync)).toEqual({ synced: 0, failed: 0 });
});
it("stops polling after membership removal or billing expiry", async () => {
  await asOrg(
    org,
    (tx) => tx`UPDATE memberships SET role='owner' WHERE user_id=${other}`,
  );
  await setMailboxAutoSync(org, user, "google", true);
  await asOrg(
    org,
    (tx) => tx`UPDATE memberships SET deleted_at=now() WHERE user_id=${user}`,
  );
  const sync = vi.fn(async () => 1);
  expect(await syncDueMailboxes(org, sync)).toEqual({ synced: 0, failed: 0 });
  await asOrg(
    org,
    (tx) => tx`UPDATE memberships SET deleted_at=NULL WHERE user_id=${user}`,
  );
  await asOrg(
    org,
    (tx) => tx`UPDATE organisations SET created_at=now()-interval '30 days'`,
  );
  expect(await syncDueMailboxes(org, sync)).toEqual({ synced: 0, failed: 0 });
  expect(sync).not.toHaveBeenCalled();
});
it("rechecks consent after a scheduler lease and keeps manual paging state", async () => {
  await setMailboxAutoSync(org, user, "google", true);
  await withOrg(
    org,
    async (tx) => {
      await tx.query(
        "UPDATE mailbox_connections SET sync_lease='lease',mail_cursor='manual-page'",
      );
    },
    user,
  );
  await syncMailbox(org, user, "google", false, "lease");
  expect(
    await withOrg(
      org,
      async (tx) =>
        (await tx.query("SELECT mail_cursor FROM mailbox_connections")).rows[0]
          .mail_cursor,
      user,
    ),
  ).toBe("manual-page");
  await setMailboxAutoSync(org, user, "google", false);
  await expect(
    syncMailbox(org, user, "google", false, "lease"),
  ).rejects.toThrow("Connect");
});

it("requires write consent and deduplicates mailbox sends, keeping outcomes private", async () => {
  const { executeMailboxOperation } =
    await import("@/lib/integrations/mailbox-writes");
  const input = {
    kind: "send" as const,
    to: "buyer@example.test",
    subject: "Hello",
    body: "Requested followup",
  };
  const key = crypto.randomUUID(),
    send = vi.fn(async () => "provider-id");
  expect(
    (await executeMailboxOperation(org, user, "google", key, input, send)).ok,
  ).toBe(false);
  await withOrg(
    org,
    async (tx) => {
      await tx.query("UPDATE mailbox_connections SET write_access=true");
    },
    user,
  );
  const results = await Promise.all([
    executeMailboxOperation(org, user, "google", key, input, send),
    executeMailboxOperation(org, user, "google", key, input, send),
  ]);
  expect(results.some((r) => r.ok)).toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
  expect(
    (await executeMailboxOperation(org, user, "google", key, input, send)).ok,
  ).toBe(true);
  expect(
    (
      await executeMailboxOperation(
        org,
        user,
        "google",
        key,
        { ...input, body: "Changed" },
        send,
      )
    ).ok,
  ).toBe(false);
  expect(
    await withOrg(
      org,
      async (tx) =>
        (await tx.query("SELECT id FROM mailbox_operations")).rowCount,
      other,
    ),
  ).toBe(0);
  expect(
    (
      await withOrg(
        org,
        async (tx) =>
          (await tx.query("SELECT payload FROM mailbox_operations")).rows[0],
        user,
      )
    ).payload,
  ).toBe("");
});
it("does not retry ambiguous writes and rejects stale calendar etags", async () => {
  const { executeMailboxOperation } =
    await import("@/lib/integrations/mailbox-writes");
  await withOrg(
    org,
    async (tx) => {
      await tx.query("UPDATE mailbox_connections SET write_access=true");
    },
    user,
  );
  const input = {
    kind: "create_event" as const,
    subject: "Review",
    start: "2027-01-01T12:00:00Z",
    end: "2027-01-01T13:00:00Z",
  };
  const key = crypto.randomUUID(),
    send = vi.fn(async (): Promise<string> => {
      throw Error("Network lost after send");
    });
  expect(
    (await executeMailboxOperation(org, user, "google", key, input, send)).ok,
  ).toBe(false);
  expect(
    (await executeMailboxOperation(org, user, "google", key, input, send)).ok,
  ).toBe(false);
  expect(send).toHaveBeenCalledTimes(1);
  expect(
    (
      await executeMailboxOperation(
        org,
        user,
        "google",
        crypto.randomUUID(),
        { kind: "delete_event", itemId: 987, etag: "old" },
        send,
      )
    ).ok,
  ).toBe(false);
  expect(send).toHaveBeenCalledTimes(1);
  const row = await withOrg(
    org,
    async (tx) =>
      (await tx.query("SELECT credentials FROM mailbox_connections")).rows[0],
    user,
  );
  expect(await unseal(row.credentials, `mailbox:${org}:${user}:google`)).toBe(
    "rotated",
  );
});
it("commits delta tombstones and cursor together, sweeping only complete snapshots", async () => {
  await syncMailbox(org, user, "google");
  vi.mocked(fetchMailbox).mockResolvedValueOnce({
    items: [],
    mailCursor: null,
    calendarCursor: null,
    state: { mail: { generation: "g", full: true, cursor: "page2" } },
    removed: [],
    sweep: [],
  });
  await syncMailbox(org, user, "google");
  expect(
    await withOrg(
      org,
      async (tx) =>
        (
          await tx.query(
            "SELECT id FROM mailbox_items WHERE deleted_at IS NULL",
          )
        ).rowCount,
      user,
    ),
  ).toBe(1);
  vi.mocked(fetchMailbox).mockResolvedValueOnce({
    items: [],
    mailCursor: null,
    calendarCursor: null,
    state: { mail: { generation: "g", full: false, anchor: "delta" } },
    removed: [],
    sweep: [{ kind: "email", generation: "g" }],
  });
  await syncMailbox(org, user, "google");
  expect(
    await withOrg(
      org,
      async (tx) =>
        (
          await tx.query(
            "SELECT id FROM mailbox_items WHERE deleted_at IS NULL",
          )
        ).rowCount,
      user,
    ),
  ).toBe(0);
  expect(
    await withOrg(
      org,
      async (tx) =>
        (await tx.query("SELECT sync_state FROM mailbox_connections")).rows[0]
          .sync_state.mail.anchor,
      user,
    ),
  ).toBe("delta");
});
