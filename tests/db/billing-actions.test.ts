import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { recordStripeCustomer, applySubscriptionEvent } from "@/lib/db/billing";

const auth = vi.hoisted(() => ({ context: vi.fn() }));
vi.mock("@/lib/auth/context", () => ({
  requireContext: auth.context,
  currentDbUser: vi.fn(),
}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
// after() needs a request scope, which a test has none of: unmocked it throws inside createInvitationAction,
// whose catch turns that into "Could not create that invitation". The work it defers (sending) is not under test.
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), after: vi.fn() }));

import * as work from "@/app/actions/work";
import * as settings from "@/app/actions/settings";
import * as people from "@/app/actions/contact-management";
import * as companies from "@/app/actions/companies";
import * as deals from "@/app/actions/deals";
import { importContactsAction } from "@/app/actions/contacts";
import { importDealsAction } from "@/app/actions/import-deals";
import {
  archiveReportAction,
  saveReportAction,
} from "@/app/actions/saved-reports";
import * as tasks from "@/app/actions/tasks";
import * as teams from "@/app/actions/teams";
import { setForecastTargetAction } from "@/app/actions/forecast";
import { createPipelineAction } from "@/app/actions/pipelines";
import {
  createInvitationAction,
  revokeInvitationAction,
} from "@/app/actions/invitations";
import { removeMemberAction } from "@/app/actions/members";

let org: number, actor: number;
beforeEach(async () => {
  await truncateAll();
  const [a] = await app<
    { org_id: string; user_id: string }[]
  >`SELECT * FROM app_signup('Billing', 'billing', 'owner@example.test', 'Owner')`;
  org = Number(a!.org_id);
  actor = Number(a!.user_id);
  auth.context.mockResolvedValue({
    user: { id: actor },
    org: { id: org, role: "owner" },
  });
});
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

/*
 * Since plans (0061) an ended trial is the Free plan, which writes for up to
 * three editors. The read-only state these tests exercise is Free with more
 * editors than that.
 */
async function overFreeLimit() {
  await migrator`UPDATE organisations SET created_at = now() - interval '15 days' WHERE id = ${org}`;
  for (const n of [1, 2, 3]) {
    const [u] = await migrator<{ id: string }[]>`INSERT INTO users (email, name) VALUES (${`extra${n}@example.test`}, 'Extra') RETURNING id`;
    await migrator`INSERT INTO memberships (org_id, user_id, role) VALUES (${org}, ${u!.id}, 'member')`;
  }
}

// Crafted direct calls, including malformed payloads, must hit the billing
// gate before parsing or writing. Hiding the UI is not what this tests.
const mutations: [string, () => Promise<unknown>][] = [
  ["save board task", () => work.saveTaskAction(null as never)],
  ["archive board task", () => work.archiveTaskAction(1, 1, true)],
  ["save sprint", () => work.saveSprintAction(null as never)],
  ["start sprint", () => work.transitionSprintAction(1, 1, "active")],
  [
    "workspace settings",
    () => settings.saveWorkspaceSettingsAction(null as never),
  ],
  ["rename team", () => settings.renameTeamAction(1, "Name", 1)],
  ["save contact", () => people.saveContactAction(null as never)],
  ["archive contact", () => people.archiveContactAction(1, 1, true)],
  ["create company", () => companies.createCompanyAction(null as never)],
  ["update company", () => companies.updateCompanyAction(null as never)],
  ["score company", () => companies.saveCompanyScoresAction(1, [])],
  ["assign owner", () => companies.assignOwnerAction([1], null)],
  ["archive company", () => companies.archiveCompaniesAction([1])],
  ["restore company", () => companies.restoreCompaniesAction([1])],
  [
    "import companies",
    () => companies.importCompaniesAction("name\nExample", true),
  ],
  ["import contacts", () => importContactsAction("name\nExample", true)],
  ["import deals", () => importDealsAction("name\nExample", 1, true)],
  ["save report", () => saveReportAction("Report", null)],
  ["archive report", () => archiveReportAction(1, 1)],
  ["create deal", () => deals.createDealAction(null as never)],
  ["edit deal", () => deals.updateDealAction(1, null as never)],
  ["create task", () => tasks.createTaskAction(null as never)],
  ["complete task", () => tasks.setTaskDoneAction(1, true, 1)],
  ["remove task", () => tasks.removeTaskAction(1, 1)],
  ["create team", () => teams.createTeamAction("Sales")],
  ["add team member", () => teams.addTeamMemberAction(1, 1)],
  ["remove team member", () => teams.removeTeamMemberAction(1, 1)],
  ["archive team", () => teams.archiveTeamAction(1)],
  ["forecast target", () => setForecastTargetAction("2030-01-01", 100)],
  ["create pipeline", () => createPipelineAction("Sales")],
  ["invite", () => createInvitationAction("rep@example.test", "member")],
];

describe("billing at the Server Action boundary", () => {
  it.each(mutations)("blocks %s on Free over its editor limit", async (_name, mutate) => {
    await overFreeLimit();
    // Paid features answer with the plan first; the rest with read-only.
    expect(await mutate()).toMatchObject({
      ok: false,
      error: expect.stringMatching(/read-only|plan/),
    });
  });

  it("blocks board moves after cancellation over the Free limit", async () => {
    await overFreeLimit();
    await recordStripeCustomer(org, "cus_cancel");
    await applySubscriptionEvent({
      customerId: "cus_cancel",
      subscriptionId: "sub_cancel",
      status: "canceled",
      seats: 1,
      periodEnd: null,
      cancelAtPeriodEnd: false,
    });
    expect(await deals.moveDealAction(1, 2)).toEqual({
      ok: false,
      reason: "read-only",
    });
  });

  it("allows a trialing owner to create a pipeline", async () => {
    expect(await createPipelineAction("New pipeline")).toMatchObject({
      ok: true,
    });
  });

  it("preserves access revocation when billing is read-only", async () => {
    const [person] = await migrator<
      { id: string }[]
    >`INSERT INTO users (email, name) VALUES ('remove@example.test', 'Removed') RETURNING id`;
    await migrator`INSERT INTO memberships (org_id, user_id, role) VALUES (${org}, ${person!.id}, 'member')`;
    const invitation = await createInvitationAction(
      "invite@example.test",
      "member",
    );
    if (!invitation.ok) throw new Error(invitation.error);
    await migrator`UPDATE organisations SET created_at = now() - interval '15 days' WHERE id = ${org}`;
    expect(await removeMemberAction(Number(person!.id))).toEqual({ ok: true });
    expect(await revokeInvitationAction(invitation.invitation.id)).toEqual({
      ok: true,
    });
    expect(
      await asOrg(
        org,
        (tx) =>
          tx`SELECT id FROM memberships WHERE user_id = ${person!.id} AND deleted_at IS NULL`,
      ),
    ).toEqual([]);
  });
});

// Role checks must hold for direct Server Action calls, even while billing is writable.
it.each(mutations.slice(0, 8))(
  "blocks new mutation %s for viewers",
  async (_name, mutate) => {
    auth.context.mockResolvedValue({
      user: { id: actor },
      org: { id: org, role: "viewer" },
    });
    expect(await mutate()).toMatchObject({ ok: false });
  },
);
it("limits workspace and sprint management to administrators", async () => {
  auth.context.mockResolvedValue({
    user: { id: actor },
    org: { id: org, role: "member" },
  });
  expect(
    await settings.saveWorkspaceSettingsAction(null as never),
  ).toMatchObject({ ok: false, error: expect.stringContaining("admins") });
  expect(await work.saveSprintAction(null as never)).toMatchObject({
    ok: false,
    error: expect.stringContaining("admins"),
  });
  expect(await work.transitionSprintAction(1, 1, "active")).toMatchObject({
    ok: false,
    error: expect.stringContaining("admins"),
  });
});
