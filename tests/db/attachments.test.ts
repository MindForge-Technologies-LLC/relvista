import { afterAll, beforeEach, expect, it } from "vitest";
import { app, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  attachmentForDownload,
  listAttachments,
  removeAttachment,
  uploadAttachment,
  type ObjectStore,
} from "@/lib/db/attachments";
import { cleanContentType, cleanFileName } from "@/lib/attachments";

/**
 * Attachments (migration 0059). The bucket is a map here; what is under test
 * is the part the database owns: a file is attached only to a live record in
 * the same workspace, another workspace cannot list or download it, viewers
 * cannot change files, removal keeps the row and deletes the bytes, and a
 * failed insert does not leave an object behind.
 */

function memoryStore() {
  const objects = new Map<string, ArrayBuffer>();
  const store: ObjectStore = {
    async put(key, body) {
      objects.set(key, body);
    },
    async get(key) {
      const body = objects.get(key);
      return body ? { body: new Blob([body]).stream(), size: body.byteLength } : null;
    },
    async delete(key) {
      objects.delete(key);
    },
  };
  return { store, objects };
}

let acme: number, owner: number, rival: number, rivalOwner: number, company: number, theirs: number;
const bytes = (n: number) => new Uint8Array(n).fill(65).buffer;

beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'owner@acme.test', 'Owner')`;
  acme = Number(a!.org_id);
  owner = Number(a!.user_id);
  const [r] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Rival', 'rival', 'owner@rival.test', 'Rival')`;
  rival = Number(r!.org_id);
  rivalOwner = Number(r!.user_id);
  const [c] = await migrator<{ id: string }[]>`INSERT INTO companies (org_id, name) VALUES (${acme}, 'Northwind') RETURNING id`;
  company = Number(c!.id);
  const [t] = await migrator<{ id: string }[]>`INSERT INTO companies (org_id, name) VALUES (${rival}, 'Theirs') RETURNING id`;
  theirs = Number(t!.id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

it("uploads to a record, lists it and serves it to the same workspace only", async () => {
  const { store, objects } = memoryStore();
  const r = await uploadAttachment(acme, owner, "owner", store, {
    kind: "company", targetId: company, name: "../../Contract.pdf", type: "application/pdf", bytes: bytes(1200),
  });
  if (!r.ok) throw new Error(r.error);
  const files = await listAttachments(acme, "company", company);
  expect(files.map((f) => [f.name, f.contentType, f.sizeBytes, f.uploadedBy])).toEqual([
    ["Contract.pdf", "application/pdf", 1200, "Owner"],
  ]);
  const download = await attachmentForDownload(acme, r.id);
  expect(download!.key.startsWith(`org/${acme}/`)).toBe(true);
  expect(objects.has(download!.key)).toBe(true);
  expect(await attachmentForDownload(rival, r.id)).toBeNull();
  expect(await listAttachments(rival, "company", company)).toEqual([]);
});

it("refuses another workspace's record, viewers, empty and oversized files", async () => {
  const { store, objects } = memoryStore();
  const input = { kind: "company", targetId: theirs, name: "a.txt", type: "text/plain", bytes: bytes(10) };
  expect(await uploadAttachment(acme, owner, "owner", store, input)).toEqual({ ok: false, error: "That record is unavailable." });
  expect((await uploadAttachment(acme, owner, "viewer", store, { ...input, targetId: company })).ok).toBe(false);
  expect((await uploadAttachment(acme, owner, "owner", store, { ...input, targetId: company, bytes: bytes(0) })).ok).toBe(false);
  expect((await uploadAttachment(acme, owner, "owner", store, { ...input, targetId: company, bytes: bytes(10 * 1024 * 1024 + 1) })).ok).toBe(false);
  expect((await uploadAttachment(acme, owner, "owner", store, { ...input, kind: "nope", targetId: company })).ok).toBe(false);
  expect(objects.size).toBe(0);
});

it("removes: keeps the row for history, deletes the bytes, and cannot be repeated", async () => {
  const { store, objects } = memoryStore();
  const r = await uploadAttachment(acme, owner, "owner", store, {
    kind: "company", targetId: company, name: "notes.txt", type: "text/plain", bytes: bytes(5),
  });
  if (!r.ok) throw new Error(r.error);
  expect((await removeAttachment(rival, rivalOwner, "owner", store, r.id)).ok).toBe(false);
  expect((await removeAttachment(acme, owner, "viewer", store, r.id)).ok).toBe(false);
  expect(await removeAttachment(acme, owner, "owner", store, r.id)).toEqual({ ok: true });
  expect(objects.size).toBe(0);
  expect(await listAttachments(acme, "company", company)).toEqual([]);
  expect(await attachmentForDownload(acme, r.id)).toBeNull();
  const [row] = await migrator<{ deleted_by: string }[]>`SELECT deleted_by FROM attachments WHERE id = ${r.id}`;
  expect(row!.deleted_by).toBe(String(owner));
  const audit = await migrator<{ operation: string }[]>`
    SELECT operation FROM audit_events WHERE entity_type = 'attachments' AND entity_id = ${r.id} ORDER BY id`;
  expect(audit.map((a) => a.operation)).toEqual(["created", "archived"]);
  expect((await removeAttachment(acme, owner, "owner", store, r.id)).ok).toBe(false);
});

it("leaves no object behind when the write fails partway", async () => {
  const { store, objects } = memoryStore();
  const failing: ObjectStore = {
    ...store,
    async put(key, body) {
      await store.put(key, body);
      // The object landed but the call reported failure, as a timeout can.
      throw new Error("simulated");
    },
  };
  await expect(
    uploadAttachment(acme, owner, "owner", failing, {
      kind: "company", targetId: company, name: "x.txt", type: "text/plain", bytes: bytes(3),
    }),
  ).rejects.toThrow("simulated");
  expect(objects.size).toBe(0);
});

it("cleans names and types", () => {
  expect(cleanFileName('C:\\fakepath\\q3 "final".pdf')).toBe("q3 final.pdf");
  expect(cleanFileName("..")).toBe("file");
  expect(cleanFileName("a".repeat(300) + ".docx")).toMatch(/^a+\.docx$/);
  expect(cleanFileName("a".repeat(300) + ".docx")).toHaveLength(200);
  expect(cleanContentType("text/html; charset=utf-8")).toBe("application/octet-stream");
  expect(cleanContentType("IMAGE/PNG")).toBe("image/png");
});
