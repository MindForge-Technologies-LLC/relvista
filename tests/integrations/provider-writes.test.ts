import { afterEach, expect, it, vi } from "vitest";
import { performProviderWrite } from "@/lib/integrations/provider-writes";
import { validMailboxOperation } from "@/lib/mailbox-operations";
afterEach(() => vi.unstubAllGlobals());
it("sends Google mail with encoded content and no interpolated body headers", async () => {
  // One request only: gmail.send cannot read the profile, so no From header
  // is written and Gmail fills it with the authorised account.
  const fetch = vi.fn(async () => Response.json({ id: "sent" }));
  vi.stubGlobal("fetch", fetch);
  await expect(
    performProviderWrite(
      "google",
      "token",
      {
        kind: "send",
        to: "buyer@example.test",
        subject: "Hello مرحبا",
        body: "Hello\r\nBcc: other@example.test",
      },
      "id",
    ),
  ).resolves.toBe("sent");
  const request = (
    fetch.mock.calls as unknown as [string, RequestInit][]
  )[0][1];
  expect(fetch).toHaveBeenCalledTimes(1);
  const raw = JSON.parse(String(request.body)).raw;
  const decoded = Buffer.from(raw, "base64url").toString();
  expect(decoded).toContain("Subject: =?UTF-8?B?");
  expect(decoded).not.toContain("\r\nBcc:");
  expect(decoded).not.toMatch(/^From:/m);
});
it("uses provider concurrency guards for calendar edits and propagates conflicts", async () => {
  const fetch = vi.fn(async () => new Response("", { status: 412 }));
  vi.stubGlobal("fetch", fetch);
  await expect(
    performProviderWrite(
      "microsoft",
      "token",
      { kind: "delete_event", itemId: 1, etag: '"version"' },
      "id",
      "remote/id",
    ),
  ).rejects.toThrow("changed");
  const [url, request] = (
    fetch.mock.calls as unknown as [string, RequestInit][]
  )[0];
  expect(url).toContain("remote%2Fid");
  expect(request.headers).toMatchObject({ "If-Match": '"version"' });
});
it("rejects header injection, unsafe IDs and reversed event dates", () => {
  expect(
    validMailboxOperation({
      kind: "send",
      to: "buyer@example.test\r\nBcc: stolen@example.test",
      subject: "Hi",
      body: "Test",
    }),
  ).toBe(false);
  expect(
    validMailboxOperation({
      kind: "delete_event",
      itemId: 1,
      etag: "x\r\nInjected:y",
    }),
  ).toBe(false);
  expect(
    validMailboxOperation({
      kind: "create_event",
      subject: "Review",
      start: "2027-01-01T13:00:00Z",
      end: "2027-01-01T12:00:00Z",
    }),
  ).toBe(false);
});
