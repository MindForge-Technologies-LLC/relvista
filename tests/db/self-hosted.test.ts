import { afterAll, afterEach, beforeEach, expect, it } from "vitest";
import { app, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { billingFor, featureError } from "@/lib/db/billing";

/*
 * The open-source edition (RELVISTA_SELF_HOSTED=true, lib/self-hosted.ts) has no plans: a workspace that
 * Relvista Cloud would hold read-only on Free is fully writable with every feature. And the switch is explicit:
 * without it, the same workspace is still on Free, so a cloud deploy cannot drift into "everything free".
 */
let org: number;
beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string }[]>`SELECT * FROM app_signup('Self', 'self-hosted', 'owner@example.test', 'Owner')`;
  org = Number(a!.org_id);
  // Trial over, four editors: over Free's limit of three.
  await migrator`UPDATE organisations SET created_at = now() - interval '15 days' WHERE id = ${org}`;
  for (const n of [1, 2, 3]) {
    const [u] = await migrator<{ id: string }[]>`INSERT INTO users (email, name) VALUES (${`extra${n}@example.test`}, 'Extra') RETURNING id`;
    await migrator`INSERT INTO memberships (org_id, user_id, role) VALUES (${org}, ${u!.id}, 'member')`;
  }
});
afterEach(() => {
  delete process.env.RELVISTA_SELF_HOSTED;
});
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

it("keeps Relvista Cloud's Free limits when the switch is off", async () => {
  const billing = await billingFor(org);
  expect(billing).toMatchObject({ plan: "free", writable: false, overEditorLimit: true });
  expect(await featureError(org, "auditLog")).not.toBeNull();
});

it("lifts plans and editor limits on a self-hosted install", async () => {
  process.env.RELVISTA_SELF_HOSTED = "true";
  const billing = await billingFor(org);
  expect(billing).toMatchObject({ plan: "premium", editorLimit: null, overEditorLimit: false, writable: true, seats: 4 });
  expect(await featureError(org, "auditLog")).toBeNull();
  expect(await featureError(org, "api")).toBeNull();
});
