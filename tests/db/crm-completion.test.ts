import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { parseMoney, moneyInput } from "@/lib/money";
import { createDeal, dealDetail, updateDeal, moveDeal } from "@/lib/db/deals";
import { updateCompany, listCompanies } from "@/lib/db/companies";
import { recordConversation } from "@/lib/db/conversations";
import { saveWorkTask, workTaskDetail } from "@/lib/db/work-management";
import { saveLead, listLeads, convertLead } from "@/lib/db/leads";
import {
  pipelineSettings,
  savePipelineSettings,
} from "@/lib/db/pipeline-settings";
import { workspaceExport } from "@/lib/db/workspace-export";
import {
  lifecycleDeal,
  opportunityList,
  stakeholder,
} from "@/lib/db/opportunities";
import { seatCount } from "@/lib/db/billing";
import { searchAll } from "@/lib/db/search";
let org: number,
  actor: number,
  rival: number,
  company: number,
  deal: number,
  stage: number;
const fields = {
  name: "Opportunity",
  valueMinor: 10025,
  probability: 20,
  expectedClose: null,
  ownerId: null,
};
beforeEach(async () => {
  await truncateAll();
  const [a] = await app<
    { org_id: string; user_id: string }[]
  >`SELECT * FROM app_signup('CRM','crm','crm@example.test','Rep')`;
  org = Number(a.org_id);
  actor = Number(a.user_id);
  const [b] = await app<
    { org_id: string }[]
  >`SELECT * FROM app_signup('Other','other','other@example.test','Other')`;
  rival = Number(b.org_id);
  await asOrg(org, (tx) => tx`SELECT app_seed_default_pipeline(${org})`);
  const [s] = await asOrg(
    org,
    (tx) =>
      tx<
        { id: string }[]
      >`SELECT id FROM pipeline_stages WHERE outcome='open' ORDER BY position LIMIT 1`,
  );
  stage = Number(s.id);
  const [c] = await asOrg(
    org,
    (tx) =>
      tx<
        { id: string }[]
      >`INSERT INTO companies(org_id,name) VALUES(${org},'Customer') RETURNING id`,
  );
  company = Number(c.id);
  const result = await createDeal(org, actor, {
    ...fields,
    companyId: company,
    stageId: stage,
  });
  if (!result.ok) throw Error(result.reason);
  deal = result.dealId;
});
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});
describe("core workflow completion", () => {
  it("keeps exact cents through the form boundary and rejects stale deal writes", async () => {
    const initial = (await dealDetail(org, deal))!;
    expect(parseMoney(moneyInput(initial.valueMinor))).toBe(10025);
    expect(
      (
        await updateDeal(org, actor, deal, {
          ...fields,
          revision: initial.revision,
          name: "Renamed",
          valueMinor: parseMoney(moneyInput(initial.valueMinor))!,
        })
      ).ok,
    ).toBe(true);
    expect(
      await updateDeal(org, actor, deal, {
        ...fields,
        revision: initial.revision,
        name: "Stale",
      }),
    ).toEqual({ ok: false, reason: "conflict" });
    expect(await dealDetail(org, deal)).toMatchObject({
      name: "Renamed",
      valueMinor: 10025,
    });
  });
  it("permits only one concurrent account writer", async () => {
    const patch = {
      name: "Changed",
      segment: null,
      ownerId: null,
      logoUrl: null,
      revision: 1,
    };
    const results = await Promise.all([
      updateCompany(org, actor, company, patch),
      updateCompany(org, actor, company, { ...patch, name: "Other change" }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([
      { ok: false, reason: "conflict" },
    ]);
    expect((await listCompanies(org)).rows[0].revision).toBe(2);
  });
  it("links next actions and refuses a foreign deal", async () => {
    const input = {
      title: "Send scope",
      description: "Follow up",
      companyId: company,
      dealId: deal,
      teamId: null,
      sprintId: null,
      assigneeId: actor,
      dueOn: "2030-01-10",
      priority: "normal" as const,
      status: "todo" as const,
    };
    const saved = await saveWorkTask(org, actor, input);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect((await workTaskDetail(org, saved.id))?.task.dealId).toBe(deal);
    expect((await saveWorkTask(rival, actor, input)).ok).toBe(false);
    expect((await opportunityList(org))[0]).toMatchObject({
      task: "Send scope",
      assignee: "Rep",
    });
  });
  it("logs actual conversations and rejects inconsistent references", async () => {
    const input = {
      companyId: company,
      contactId: null,
      dealId: deal,
      kind: "call" as const,
      subject: "Discussed scope",
      body: "Needs a proposal",
      occurredAt: new Date().toISOString(),
    };
    expect((await recordConversation(org, actor, input)).ok).toBe(true);
    expect((await recordConversation(rival, actor, input)).ok).toBe(false);
    expect(
      (await recordConversation(org, actor, { ...input, companyId: 999999 }))
        .ok,
    ).toBe(false);
    expect((await searchAll(org, "Needs a proposal")).records[0].kind).toBe(
      "Activity",
    );
    expect((await searchAll(rival, "Needs a proposal")).records).toEqual([]);
  });
  it("qualifies and converts once, retaining acquisition source", async () => {
    await saveLead(org, actor, {
      name: "Buyer",
      email: "buyer@example.test",
      companyName: "Customer",
      source: "Referral",
      notes: "Budget confirmed",
      ownerId: actor,
      status: "qualified",
    });
    const lead = (await listLeads(org))[0];
    expect(
      (await convertLead(rival, actor, lead.id, lead.revision, stage, 10025))
        .ok,
    ).toBe(false);
    expect(
      (await convertLead(org, actor, lead.id, lead.revision, stage, 10025)).ok,
    ).toBe(true);
    expect(
      (await convertLead(org, actor, lead.id, lead.revision, stage, 10025)).ok,
    ).toBe(false);
    expect((await listLeads(org))[0]).toMatchObject({
      status: "converted",
      source: "Referral",
    });
    expect((await listCompanies(org)).matched).toBe(1);
  });
  it("configures stages without destroying historical meaning", async () => {
    const p = (await pipelineSettings(org))[0];
    const next = {
      ...p,
      name: "Services",
      stages: p.stages.map((s) => ({
        ...s,
        name: s.id === stage ? "Discovery call" : s.name,
      })),
    };
    expect((await savePipelineSettings(org, actor, next)).ok).toBe(true);
    expect((await savePipelineSettings(org, actor, next)).ok).toBe(false);
    const latest = (await pipelineSettings(org))[0];
    latest.stages.find((s) => s.id === stage)!.outcome = "won";
    expect((await savePipelineSettings(org, actor, latest)).ok).toBe(false);
  });
  it("records loss reasons and archives reversibly", async () => {
    const [lost] = await asOrg(
      org,
      (tx) =>
        tx<
          { id: string }[]
        >`SELECT id FROM pipeline_stages WHERE outcome='lost' LIMIT 1`,
    );
    await moveDeal(org, actor, deal, Number(lost.id));
    let revision = (await dealDetail(org, deal))!.revision;
    expect(
      (
        await lifecycleDeal(org, actor, deal, revision, {
          kind: "reason",
          reason: "Budget withdrawn",
        })
      ).ok,
    ).toBe(true);
    revision = (await dealDetail(org, deal))!.revision;
    expect(
      (await lifecycleDeal(org, actor, deal, revision, { kind: "archive" })).ok,
    ).toBe(true);
    expect(await dealDetail(org, deal)).toBeNull();
    expect(await opportunityList(org, null, true)).toHaveLength(1);
    expect(
      (await lifecycleDeal(org, actor, deal, revision + 1, { kind: "restore" }))
        .ok,
    ).toBe(true);
  });
  it("scopes stakeholders and exports complete relationships without credentials", async () => {
    const [contact] = await asOrg(
      org,
      (tx) =>
        tx<
          { id: string }[]
        >`INSERT INTO contacts(org_id,company_id,name) VALUES(${org},${company},'Buyer') RETURNING id`,
    );
    expect(
      (await stakeholder(org, actor, deal, Number(contact.id), "Sponsor")).ok,
    ).toBe(true);
    expect(
      (await stakeholder(rival, actor, deal, Number(contact.id), "Sponsor")).ok,
    ).toBe(false);
    const data = (await workspaceExport(org)) as {
      companies: unknown[];
      deals: unknown[];
      activities: unknown[];
    };
    expect(data.companies).toHaveLength(1);
    expect(data.deals).toHaveLength(1);
    expect(data.activities.length).toBeGreaterThan(0);
    expect(JSON.stringify(data)).not.toContain("token_hash");
  });
  it("excludes viewers from billable editors", async () => {
    const [viewer] = await migrator<
      { id: string }[]
    >`INSERT INTO users(email,name) VALUES('viewer@example.test','Viewer') RETURNING id`;
    await migrator`INSERT INTO memberships(org_id,user_id,role) VALUES(${org},${viewer.id},'viewer')`;
    expect(await seatCount(org)).toBe(1);
  });
});
