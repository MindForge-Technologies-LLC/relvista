import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { companyNames, importCompanies, listCompanies } from "@/lib/db/companies";
import { companyRowToView } from "@/lib/db/to-view";
import { companiesCsvRows } from "@/lib/companies";
import { toCsv } from "@/lib/csv";
import { importable, readImport } from "@/lib/import";
import { listMembers, listOpenStages } from "@/lib/db/org";
import { listNotifications } from "@/lib/db/notifications";

/**
 * Importing a file of accounts.
 *
 * The parsing half is covered in `tests/companies/csv-import.test.ts` and
 * needs no database. This is the half that writes: several companies, their
 * deals and their opening notes, in one transaction, under forced row-level
 * security as `crm_app` — which is how the application runs.
 *
 * The property worth defending is that it is all or nothing. A half-written
 * import is the worst outcome available: nobody can tell which rows landed,
 * re-running the file duplicates whatever did, and the totals in between
 * describe no version of the data.
 */

let acme: number;
let acmeUser: number;
let globex: number;
let globexUser: number;
let stageId: number;

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  acmeUser = Number(a!.user_id);

  const [g] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Globex', 'globex', 'rep@globex.test', 'Globex Rep')`;
  globex = Number(g!.org_id);
  globexUser = Number(g!.user_id);

  // Both workspaces get a pipeline: the round-trip case imports into the
  // second one, and a workspace with no open stage is a different test.
  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  await asOrg(globex, (tx) => tx`SELECT app_seed_default_pipeline(${globex})`);
  stageId = (await listOpenStages(acme))[0]!.id;
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

const ROW = {
  segment: "Enterprise",
  ownerId: null,
  pipelineValueMinor: 0,
  openDeals: 0,
  winProbability: 0,
  interactionDate: null,
  interactionLabel: null,
};

describe("importing companies", () => {
  it("writes every row in one go and reports them back", async () => {
    const { companies } = await importCompanies(
      acme,
      acmeUser,
      [
        { ...ROW, name: "Northwind" },
        { ...ROW, name: "Contoso", segment: "SMB" },
        { ...ROW, name: "Fabrikam", segment: null },
      ],
      stageId,
    );

    expect(companies.map((c) => c.name)).toEqual(["Northwind", "Contoso", "Fabrikam"]);

    const { rows } = await listCompanies(acme);
    expect(rows.map((row) => row.name).sort()).toEqual([
      "Contoso",
      "Fabrikam",
      "Northwind",
    ]);
    expect(rows.find((row) => row.name === "Contoso")!.segment).toBe("SMB");
  });

  it("turns a pipeline figure into deals that add back up to it", async () => {
    /*
     * 100,001 cents across 3 deals does not divide evenly. The split puts
     * the remainder on the first deal, so the company's pipeline value is
     * the figure in the file to the cent rather than a cent short — which
     * is the only reason a later "do the numbers match" check can be
     * unambiguous.
     */
    await importCompanies(
      acme,
      acmeUser,
      [{ ...ROW, name: "Northwind", pipelineValueMinor: 100_001, openDeals: 3, winProbability: 40 }],
      stageId,
    );

    const [company] = (await listCompanies(acme)).rows;
    expect(company!.openDeals).toBe(3);
    expect(company!.pipelineValueMinor).toBe(100_001);
    expect(company!.winProbability).toBe(40);
  });

  it("files each row's deals and note under that row's company, even with duplicate names", async () => {
    /*
     * The import is batched: companies, deals and notes are three statements,
     * matched back to rows by position. A row with no deals between two that
     * have some, and two rows sharing a name, are the cases where an
     * off-by-one or a lookup by name would put money on the wrong account.
     */
    await importCompanies(
      acme,
      acmeUser,
      [
        { ...ROW, name: "Twin", pipelineValueMinor: 30_000, openDeals: 3, winProbability: 30, interactionLabel: "first" },
        { ...ROW, name: "Empty" },
        { ...ROW, name: "Twin", pipelineValueMinor: 5_00, openDeals: 1, winProbability: 90, interactionLabel: "second" },
        { ...ROW, name: "Solo", pipelineValueMinor: 7_77, openDeals: 2, winProbability: 50 },
      ],
      stageId,
    );

    const rows = await asOrg(
      acme,
      (tx) => tx<{ id: string; name: string; deals: number; value: string; note: string | null }[]>`
        SELECT c.id, c.name,
               (SELECT count(*)::int FROM deals d WHERE d.company_id = c.id) AS deals,
               (SELECT coalesce(sum(value_minor), 0)::text FROM deals d WHERE d.company_id = c.id) AS value,
               (SELECT subject FROM activities a WHERE a.company_id = c.id) AS note
          FROM companies c ORDER BY c.id`,
    );
    expect(rows.map(({ name, deals, value, note }) => ({ name, deals, value, note }))).toEqual([
      { name: "Twin", deals: 3, value: "30000", note: "first" },
      { name: "Empty", deals: 0, value: "0", note: null },
      { name: "Twin", deals: 1, value: "500", note: "second" },
      { name: "Solo", deals: 2, value: "777", note: null },
    ]);
  });

  it("writes the opening note only when the file gave one", async () => {
    await importCompanies(
      acme,
      acmeUser,
      [
        { ...ROW, name: "Northwind", interactionLabel: "Intro call" },
        { ...ROW, name: "Contoso" },
      ],
      stageId,
    );

    const notes = await asOrg(
      acme,
      (tx) => tx<{ subject: string; name: string }[]>`
        SELECT a.subject, c.name
          FROM activities a JOIN companies c ON c.id = a.company_id
         ORDER BY c.name`,
    );

    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ subject: "Intro call", name: "Northwind" });
  });

  it("raises one notification for the batch, not one per account", async () => {
    await importCompanies(
      acme,
      acmeUser,
      [
        { ...ROW, name: "Northwind" },
        { ...ROW, name: "Contoso" },
        { ...ROW, name: "Fabrikam" },
      ],
      stageId,
    );

    const notifications = await listNotifications(acme, acmeUser);
    // Sign-up writes none, so everything here is the import.
    expect(notifications).toHaveLength(1);
    expect(notifications[0]!.message).toBe("imported 3 companies");
    // Not pinned to an arbitrary one of the three.
    expect(notifications[0]!.companyId).toBeNull();
  });

  it("names the account when only one was imported", async () => {
    await importCompanies(acme, acmeUser, [{ ...ROW, name: "Northwind" }], stageId);

    const [notification] = await listNotifications(acme, acmeUser);
    expect(notification!.message).toBe("imported Northwind");
  });

  it("writes nothing at all when one row fails", async () => {
    /*
     * A stage that is not open is the failure the data layer raises on, and
     * it is raised on the second of three rows. If the transaction were per
     * row, Northwind would exist and the person would be told the import
     * failed.
     */
    const closed = await asOrg(
      acme,
      (tx) => tx<{ id: string }[]>`
        SELECT id FROM pipeline_stages WHERE outcome <> 'open' ORDER BY position LIMIT 1`,
    );

    await expect(
      importCompanies(
        acme,
        acmeUser,
        [
          { ...ROW, name: "Northwind" },
          { ...ROW, name: "Contoso", openDeals: 1, pipelineValueMinor: 1000 },
          { ...ROW, name: "Fabrikam" },
        ],
        Number(closed[0]!.id),
      ),
    ).rejects.toThrow(/pipeline stage/);

    expect((await listCompanies(acme)).rows).toEqual([]);
    expect(await listNotifications(acme, acmeUser)).toEqual([]);
  });

  it("imports the companies without deals when there is no open stage", async () => {
    /*
     * A workspace whose pipeline has been emptied still gets its accounts.
     * Refusing the whole file over a missing stage would mean the one thing
     * the person wanted — their account list — is the thing they cannot
     * have.
     */
    const { companies, deals } = await importCompanies(
      acme,
      acmeUser,
      [{ ...ROW, name: "Northwind", openDeals: 4, pipelineValueMinor: 500_000 }],
      null,
    );

    expect(companies).toHaveLength(1);
    expect(deals).toBe(0);

    const [company] = (await listCompanies(acme)).rows;
    expect(company!.openDeals).toBe(0);
    expect(company!.pipelineValueMinor).toBe(0);
  });

  it("files the deals under the owner the row names", async () => {
    await importCompanies(
      acme,
      acmeUser,
      [{ ...ROW, name: "Northwind", ownerId: acmeUser, openDeals: 2, pipelineValueMinor: 20_000 }],
      stageId,
    );

    const deals = await asOrg(
      acme,
      (tx) => tx<{ owner_id: string | null; name: string }[]>`
        SELECT owner_id, name FROM deals ORDER BY name`,
    );

    expect(deals).toHaveLength(2);
    expect(deals.every((deal) => Number(deal.owner_id) === acmeUser)).toBe(true);
    // Named for where they came from rather than looking hand-entered.
    expect(deals[0]!.name).toBe("Northwind — Imported 1");
  });

  it("does nothing, and says so, for an empty list", async () => {
    const result = await importCompanies(acme, acmeUser, [], stageId);
    expect(result).toEqual({ companies: [], deals: 0 });
    expect(await listNotifications(acme, acmeUser)).toEqual([]);
  });

  it("keeps an import inside the organisation that ran it", async () => {
    await importCompanies(acme, acmeUser, [{ ...ROW, name: "Northwind" }], stageId);

    expect((await listCompanies(globex)).rows).toEqual([]);
    expect(await listNotifications(globex, globexUser)).toEqual([]);

    // And the raw table agrees, read as the owner rather than through a
    // policy that could be the thing that is wrong.
    const all = await migrator<{ org_id: string }[]>`SELECT org_id FROM companies`;
    expect(all.map((row) => Number(row.org_id))).toEqual([acme]);
  });
});

describe("companyNames", () => {
  it("lists the names the workspace already has, so a preview can warn", async () => {
    await importCompanies(
      acme,
      acmeUser,
      [
        { ...ROW, name: "Northwind" },
        { ...ROW, name: "Contoso" },
      ],
      stageId,
    );

    expect(await companyNames(acme)).toEqual(["Contoso", "Northwind"]);
  });

  it("does not leak another workspace's account names", async () => {
    await importCompanies(acme, acmeUser, [{ ...ROW, name: "Northwind" }], stageId);
    expect(await companyNames(globex)).toEqual([]);
  });

  it("forgets an archived account, because the name is free again", async () => {
    await importCompanies(acme, acmeUser, [{ ...ROW, name: "Northwind" }], stageId);
    await asOrg(acme, (tx) => tx`UPDATE companies SET deleted_at = now()`);

    expect(await companyNames(acme)).toEqual([]);
  });
});

describe("a file this workspace exported", () => {
  it("comes back as the same accounts", async () => {
    /*
     * The end-to-end property, minus the dialog: create accounts, export
     * them exactly as the toolbar does, read that file back exactly as the
     * action does, import it into a second workspace, and the figures match.
     *
     * This is the case people actually hit — the first file anybody imports
     * is usually one this product wrote — and it is the one where a quoted
     * comma, the formula guard, the combined segment column and the
     * "Unassigned" placeholder all have to survive at once.
     */
    await importCompanies(
      acme,
      acmeUser,
      [
        {
          ...ROW,
          // A comma, so the export has to quote it and the parser has to
          // put it back together.
          name: "Acme, Inc",
          segment: "Enterprise",
          ownerId: acmeUser,
          pipelineValueMinor: 312_000_00,
          openDeals: 3,
          winProbability: 64,
        },
        // No owner, so the export writes "Unassigned" where a name goes.
        { ...ROW, name: "Beta Holdings", segment: "SMB" },
      ],
      stageId,
    );

    const exported = toCsv(companiesCsvRows((await listCompanies(acme)).rows.map(companyRowToView)));

    const members = (await listMembers(globex)).map((member) => ({
      id: member.id,
      name: member.name,
      email: member.email,
    }));
    const reading = readImport(exported, { members, existingNames: [] });

    expect(reading.fatal).toBeNull();
    expect(reading.rows.every((row) => row.problems.length === 0)).toBe(true);
    // Nobody in Globex is called "Acme Rep", so the owner column resolves to
    // nobody rather than to a stranger.
    expect(reading.rows.every((row) => row.owner.state !== "matched")).toBe(true);

    await importCompanies(
      globex,
      globexUser,
      importable(reading.rows, true).map((row) => ({
        name: row.name,
        segment: row.segment,
        ownerId: null,
        pipelineValueMinor: Math.round(row.pipelineValue * 100),
        openDeals: row.openDeals,
        winProbability: row.winProbability,
        interactionDate: null,
        interactionLabel: row.interactionLabel,
      })),
      (await listOpenStages(globex))[0]?.id ?? null,
    );

    const copied = (await listCompanies(globex)).rows;
    expect(copied.map((row) => row.name).sort()).toEqual(["Acme, Inc", "Beta Holdings"]);

    const acmeCopy = copied.find((row) => row.name === "Acme, Inc")!;
    expect(acmeCopy.segment).toBe("Enterprise");
    expect(acmeCopy.openDeals).toBe(3);
    expect(acmeCopy.pipelineValueMinor).toBe(312_000_00);
    expect(acmeCopy.winProbability).toBe(64);
  });
});
