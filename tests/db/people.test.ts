import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { createCompany } from "@/lib/db/companies";
import { listOpenStages } from "@/lib/db/org";
import { personProfile } from "@/lib/db/people";

/**
 * One person's book of business.
 *
 * The panel this feeds showed figures invented from a fixture, so the tests
 * that matter are the arithmetic ones — a weighted probability over the whole
 * book, totals that survive the list being capped — and the tenancy one: a
 * user id from another organisation must read as nobody rather than as a
 * name and an email.
 */

let acme: number;
let acmeRep: number;
let acmeBoss: number;
let other: number;
let otherRep: number;
let stageId: number;

const BASE = {
  segment: "Enterprise",
  logoUrl: null,
  dealLabel: "New Logo",
  interactionDate: null,
  interactionLabel: null,
};

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  acmeRep = Number(a!.user_id);

  const [b] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Other', 'other', 'rep@other.test', 'Other Rep')`;
  other = Number(b!.org_id);
  otherRep = Number(b!.user_id);

  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  stageId = (await listOpenStages(acme))[0]!.id;

  /*
   * A second member of Acme, so "their accounts" can be wrong in a way a
   * single-member workspace would hide.
   *
   * Seeded as the migrator, not the app: `users` is a global table the
   * application is not allowed to write directly — sign-up goes through
   * `app_signup` and a Clerk sign-in through `app_resolve_clerk_user`, both
   * SECURITY DEFINER. An insert as `crm_app` is refused, which is the policy
   * working rather than a problem with the fixture.
   */
  const [boss] = await migrator<{ id: string }[]>`
    INSERT INTO users (email, name) VALUES ('boss@acme.test', 'Acme Boss')
    RETURNING id`;
  acmeBoss = Number(boss!.id);
  await migrator`
    INSERT INTO memberships (org_id, user_id, role)
    VALUES (${acme}, ${acmeBoss}, 'admin')`;
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("a person's profile", () => {
  it("reports who they are from memberships, not from a name", async () => {
    const profile = await personProfile(acme, acmeBoss);

    expect(profile).not.toBeNull();
    expect(profile!.name).toBe("Acme Boss");
    expect(profile!.email).toBe("boss@acme.test");
    expect(profile!.role).toBe("admin");
    expect(profile!.totals.accounts).toBe(0);
  });

  it("counts only the accounts that person owns", async () => {
    await createCompany(acme, acmeRep, {
      ...BASE,
      name: "Theirs",
      ownerId: acmeRep,
      pipelineValueMinor: 100_000_00,
      openDeals: 2,
      winProbability: 40,
      stageId,
    });
    await createCompany(acme, acmeRep, {
      ...BASE,
      name: "Somebody else's",
      ownerId: acmeBoss,
      pipelineValueMinor: 900_000_00,
      openDeals: 1,
      winProbability: 90,
      stageId,
    });

    const profile = await personProfile(acme, acmeRep);

    expect(profile!.totals.accounts).toBe(1);
    expect(profile!.totals.openDeals).toBe(2);
    expect(profile!.totals.pipelineValueMinor).toBe(100_000_00);
    expect(profile!.accounts.map((a) => a.name)).toEqual(["Theirs"]);
  });

  it("weights the win probability by money across the whole book", async () => {
    /*
     * A $900k account at 90% and a $100k one at 10% average to 50%, which
     * describes neither. Weighted: (900k×90 + 100k×10) / 1m = 82%.
     */
    await createCompany(acme, acmeRep, {
      ...BASE,
      name: "Big",
      ownerId: acmeRep,
      pipelineValueMinor: 900_000_00,
      openDeals: 1,
      winProbability: 90,
      stageId,
    });
    await createCompany(acme, acmeRep, {
      ...BASE,
      name: "Small",
      ownerId: acmeRep,
      pipelineValueMinor: 100_000_00,
      openDeals: 1,
      winProbability: 10,
      stageId,
    });

    const profile = await personProfile(acme, acmeRep);

    expect(profile!.totals.winProbability).toBe(82);
    expect(profile!.totals.pipelineValueMinor).toBe(1_000_000_00);
  });

  it("totals the whole book even though the list is capped", async () => {
    // 60 accounts against a cap of 50. If the totals were summed from the
    // rows returned, "Pipeline" would be short by ten accounts.
    for (let i = 0; i < 60; i += 1) {
      await createCompany(acme, acmeRep, {
        ...BASE,
        name: `Account ${i}`,
        ownerId: acmeRep,
        pipelineValueMinor: 1_000_00,
        openDeals: 1,
        winProbability: 50,
        stageId,
      });
    }

    const profile = await personProfile(acme, acmeRep);

    expect(profile!.accounts).toHaveLength(50);
    expect(profile!.totals.accounts).toBe(60);
    expect(profile!.totals.openDeals).toBe(60);
    expect(profile!.totals.pipelineValueMinor).toBe(60_000_00);
  });

  it("ignores closed and won deals in the pipeline figure", async () => {
    await createCompany(acme, acmeRep, {
      ...BASE,
      name: "Half closed",
      ownerId: acmeRep,
      pipelineValueMinor: 200_000_00,
      openDeals: 2,
      winProbability: 50,
      stageId,
    });

    await asOrg(
      acme,
      (tx) => tx`
        UPDATE deals SET closed_at = now()
         WHERE id = (SELECT min(id) FROM deals)`,
    );

    const profile = await personProfile(acme, acmeRep);

    expect(profile!.totals.openDeals).toBe(1);
    expect(profile!.totals.pipelineValueMinor).toBe(100_000_00);
  });

  it("reads a user from another organisation as nobody", async () => {
    // `users` is global. Scoped by org id alone, this would hand out the
    // name and email of somebody in a different workspace.
    expect(await personProfile(acme, otherRep)).toBeNull();
    expect(await personProfile(other, acmeRep)).toBeNull();
  });
});
