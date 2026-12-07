import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll, type Sql } from "./harness";
import { endPool } from "@/lib/db/client";
import { listCompanies } from "@/lib/db/companies";
import { listOpenStages } from "@/lib/db/org";

/**
 * The companies list: its filters, its sort, and the totals beside it.
 *
 * These assertions used to live in `tests/companies/filter.test.ts`, against
 * a `filterCompanies` that ran in the browser over whatever rows had already
 * been sent. That function is gone — every rule it applied is a predicate in
 * this query now — so the tests had to move with it. A test of a function
 * nothing calls would have gone on reporting that the bug below could not
 * come back while the code that could bring it back went unexercised.
 *
 * The bug, for the record: an account nobody had touched was given
 * `activityDays: 9999`, the default window was 90 days, `9999 <= 90` was
 * false, and the row vanished from the table while the sidebar went on
 * counting it. The form said the company had been created and it was
 * nowhere. "Never" is not a large number of days.
 *
 * The second thing these cover is the reason the filters moved at all: the
 * page is capped, so `matched` and the summary have to describe the whole
 * filtered set rather than the slice that fits. A sum over the first page
 * presented as the pipeline is the same class of error as the sentinel.
 */

let acme: number;
let rep: number;
let boss: number;
let other: number;

type Stage = { id: number; name: string; probability: number; pipelineId: number };
let stages: Stage[];

/** Minor units, so the numbers below read as dollars. */
const K = 100_000;

async function company(
  tx: Sql,
  orgId: number,
  name: string,
  ownerId: number | null = null,
  segment: string | null = null,
) {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO companies (org_id, name, owner_id, segment)
    VALUES (${orgId}, ${name}, ${ownerId}, ${segment}) RETURNING id`;
  return Number(row!.id);
}

async function deal(
  tx: Sql,
  orgId: number,
  companyId: number,
  stage: Stage,
  valueMinor: number,
  probability: number,
) {
  await tx`
    INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, name,
                       value_minor, probability)
    VALUES (${orgId}, ${companyId}, ${stage.pipelineId}, ${stage.id},
            ${`${stage.name} deal`}, ${valueMinor}, ${probability})`;
}

/** `daysAgo` so a test can straddle a window boundary on purpose. */
async function activity(
  tx: Sql,
  orgId: number,
  companyId: number,
  daysAgo: number,
) {
  await tx`
    INSERT INTO activities (org_id, company_id, kind, subject, occurred_at)
    VALUES (${orgId}, ${companyId}, 'note', ${`${daysAgo}d ago`},
            now() - make_interval(days => ${daysAgo}))`;
}

function stage(name: string): Stage {
  const found = stages.find((s) => s.name === name);
  if (!found) throw new Error(`no stage ${name}`);
  return found;
}

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  rep = Number(a!.user_id);

  const [b] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Other', 'other', 'rep@other.test', 'Other Rep')`;
  other = Number(b!.org_id);

  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  await asOrg(other, (tx) => tx`SELECT app_seed_default_pipeline(${other})`);
  stages = await listOpenStages(acme);

  /*
   * A second colleague with the *same display name* as the first. That is
   * the whole point of them: a filter keyed on the name cannot tell these
   * two apart, and they do not share a pipeline.
   */
  const [second] = await migrator<{ id: string }[]>`
    INSERT INTO users (email, name) VALUES ('boss@acme.test', 'Acme Rep')
    RETURNING id`;
  boss = Number(second!.id);
  await migrator`
    INSERT INTO memberships (org_id, user_id, role)
    VALUES (${acme}, ${boss}, 'admin')`;
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("the activity window", () => {
  it("shows an account nobody has touched yet", async () => {
    await asOrg(acme, (tx) => company(tx, acme, "Northwind"));

    // The whole bug, in one assertion.
    const { rows, matched } = await listCompanies(acme);

    expect(rows.map((r) => r.name)).toEqual(["Northwind"]);
    expect(matched).toBe(1);
    expect(rows[0]!.daysSinceActivity).toBeNull();
  });

  it("keeps every account when no window is given", async () => {
    await asOrg(acme, async (tx) => {
      const never = await company(tx, acme, "Never");
      const old = await company(tx, acme, "Ancient");
      const fresh = await company(tx, acme, "Fresh");
      await activity(tx, acme, old, 400);
      await activity(tx, acme, fresh, 1);
      return [never, old, fresh];
    });

    expect((await listCompanies(acme)).matched).toBe(3);
  });

  it("excludes an untouched account once a window is chosen", async () => {
    await asOrg(acme, async (tx) => {
      await company(tx, acme, "Never");
      const recent = await company(tx, acme, "Recent");
      await activity(tx, acme, recent, 3);
    });

    const { rows, matched } = await listCompanies(acme, { activityWindow: 30 });

    // "Touched in the last 30 days" genuinely does not describe an account
    // that has never been touched — but only once the filter is asked for.
    expect(rows.map((r) => r.name)).toEqual(["Recent"]);
    expect(matched).toBe(1);
  });

  it("respects the window boundary", async () => {
    await asOrg(acme, async (tx) => {
      const on = await company(tx, acme, "On");
      const over = await company(tx, acme, "Over");
      await activity(tx, acme, on, 30);
      await activity(tx, acme, over, 31);
    });

    const { rows } = await listCompanies(acme, { activityWindow: 30 });

    expect(rows.map((r) => r.name)).toEqual(["On"]);
  });
});

describe("the owner filter", () => {
  it("filters by id rather than display name", async () => {
    // Both users are called "Acme Rep" on purpose: a filter keyed on the
    // name would return both accounts, and these two do not share a pipeline.
    await asOrg(acme, async (tx) => {
      await company(tx, acme, "Mine", rep);
      await company(tx, acme, "Theirs", boss);
    });

    const { rows } = await listCompanies(acme, { ownerId: rep });

    expect(rows.map((r) => r.name)).toEqual(["Mine"]);
  });

  it("treats unassigned as its own filter", async () => {
    await asOrg(acme, async (tx) => {
      await company(tx, acme, "Nobody", null);
      await company(tx, acme, "Owned", rep);
    });

    const { rows } = await listCompanies(acme, { unassignedOwner: true });

    expect(rows.map((r) => r.name)).toEqual(["Nobody"]);
  });

  it("returns everybody's when neither is set", async () => {
    await asOrg(acme, async (tx) => {
      await company(tx, acme, "Nobody", null);
      await company(tx, acme, "Owned", rep);
    });

    expect((await listCompanies(acme)).matched).toBe(2);
  });
});

describe("the stage filter", () => {
  it("matches a segment", async () => {
    await asOrg(acme, async (tx) => {
      await company(tx, acme, "Big", null, "Enterprise");
      await company(tx, acme, "Small", null, "SMB");
    });

    const { rows } = await listCompanies(acme, { stage: "Enterprise" });

    expect(rows.map((r) => r.name)).toEqual(["Big"]);
  });

  it("matches the name of a stage an open deal sits in", async () => {
    await asOrg(acme, async (tx) => {
      const demo = await company(tx, acme, "In Demo");
      const disc = await company(tx, acme, "In Discovery");
      await deal(tx, acme, demo, stage("Demo"), 10 * K, 50);
      await deal(tx, acme, disc, stage("Discovery"), 10 * K, 50);
    });

    const { rows } = await listCompanies(acme, { stage: "Demo" });

    expect(rows.map((r) => r.name)).toEqual(["In Demo"]);
  });

  it("ignores the stage of a closed deal, as the chips do", async () => {
    /*
     * The row's chips come from the same lateral, which only counts open
     * deals — so a company whose only Demo deal is closed shows no Demo
     * chip, and must not answer to a Demo filter either. The two have to
     * agree or the filter contradicts what is on the row.
     */
    const id = await asOrg(acme, async (tx) => {
      const made = await company(tx, acme, "Was In Demo");
      await deal(tx, acme, made, stage("Demo"), 10 * K, 50);
      await tx`UPDATE deals SET closed_at = now() WHERE company_id = ${made}`;
      return made;
    });

    expect((await listCompanies(acme, { stage: "Demo" })).rows).toEqual([]);
    // Still listed when nothing is filtered, and showing no stage chips.
    const { rows } = await listCompanies(acme);
    expect(rows.map((r) => r.id)).toEqual([id]);
    expect(rows[0]!.stages).toEqual([]);
  });

  it("narrows by name, case-insensitively, anywhere in the string", async () => {
    /*
     * `search` has no control on the toolbar yet — ⌘K is a different, global
     * search — so this is here to keep the parameter honest. An untested
     * filter is one nobody has checked, and the screen will want a name box
     * on this table before long.
     */
    await asOrg(acme, async (tx) => {
      await company(tx, acme, "Northwind Traders");
      await company(tx, acme, "Southwind Co");
      await company(tx, acme, "Acme");
    });

    const { rows, matched } = await listCompanies(acme, { search: "wind" });

    expect(rows.map((r) => r.name).sort()).toEqual([
      "Northwind Traders",
      "Southwind Co",
    ]);
    expect(matched).toBe(2);
  });

  it("finds nothing for a stage name that does not exist", async () => {
    await asOrg(acme, (tx) => company(tx, acme, "Northwind", null, "SMB"));

    // A renamed stage in an old link: an empty table is the honest answer.
    expect((await listCompanies(acme, { stage: "Bespoke" })).matched).toBe(0);
  });
});

describe("sorting", () => {
  it("orders by pipeline value, largest first, by default", async () => {
    await asOrg(acme, async (tx) => {
      const small = await company(tx, acme, "Small");
      const big = await company(tx, acme, "Big");
      const none = await company(tx, acme, "None");
      await deal(tx, acme, small, stage("Demo"), 10 * K, 50);
      await deal(tx, acme, big, stage("Demo"), 90 * K, 50);
      return [small, big, none];
    });

    const { rows } = await listCompanies(acme);

    // An account with no open deals is worth nothing, not unknown, so it
    // sorts last rather than dropping out.
    expect(rows.map((r) => r.name)).toEqual(["Big", "Small", "None"]);
  });

  it("orders by name", async () => {
    await asOrg(acme, async (tx) => {
      await company(tx, acme, "Zebra");
      await company(tx, acme, "Apple");
    });

    expect((await listCompanies(acme, { sortBy: "name" })).rows.map((r) => r.name))
      .toEqual(["Apple", "Zebra"]);
  });

  it("orders by last activity, and puts the never-touched last", async () => {
    await asOrg(acme, async (tx) => {
      const old = await company(tx, acme, "Old");
      const recent = await company(tx, acme, "Recent");
      await company(tx, acme, "Never");
      await activity(tx, acme, old, 90);
      await activity(tx, acme, recent, 2);
    });

    const { rows } = await listCompanies(acme, { sortBy: "lastActivity" });

    expect(rows.map((r) => r.name)).toEqual(["Recent", "Old", "Never"]);
  });
});

describe("the totals beside the list", () => {
  it("sums the whole filtered set, in minor units", async () => {
    await asOrg(acme, async (tx) => {
      const a = await company(tx, acme, "A", rep);
      const b = await company(tx, acme, "B", null);
      await deal(tx, acme, a, stage("Demo"), 300 * K, 80);
      await deal(tx, acme, a, stage("Discovery"), 100 * K, 20);
      await deal(tx, acme, b, stage("Demo"), 100 * K, 40);
    });

    const { matched, summary } = await listCompanies(acme);

    expect(matched).toBe(2);
    expect(summary.pipelineMinor).toBe(500 * K);
    expect(summary.openDeals).toBe(3);
    expect(summary.largestPipelineMinor).toBe(400 * K);
    expect(summary.unassigned).toBe(1);
  });

  it("narrows with the filters", async () => {
    await asOrg(acme, async (tx) => {
      const mine = await company(tx, acme, "Mine", rep);
      const theirs = await company(tx, acme, "Theirs", boss);
      await deal(tx, acme, mine, stage("Demo"), 200 * K, 50);
      await deal(tx, acme, theirs, stage("Demo"), 800 * K, 50);
    });

    const { matched, summary } = await listCompanies(acme, { ownerId: rep });

    // The totals answer the question the filters asked, not a different one.
    expect(matched).toBe(1);
    expect(summary.pipelineMinor).toBe(200 * K);
  });

  it("weights win probability by value, not by account", async () => {
    await asOrg(acme, async (tx) => {
      const big = await company(tx, acme, "Big");
      const small = await company(tx, acme, "Small");
      await deal(tx, acme, big, stage("Demo"), 500 * K, 20);
      await deal(tx, acme, small, stage("Demo"), 5 * K, 90);
    });

    const { summary } = await listCompanies(acme);

    // A plain mean would be 55%, which describes neither account. The money
    // is what a forecast is about: (500×20 + 5×90) / 505 ≈ 21.
    expect(summary.weightedProbability).toBe(21);
  });

  it("falls back to the plain mean when nothing is worth anything", async () => {
    await asOrg(acme, async (tx) => {
      const a = await company(tx, acme, "A");
      const b = await company(tx, acme, "B");
      await deal(tx, acme, a, stage("Demo"), 0, 40);
      await deal(tx, acme, b, stage("Demo"), 0, 60);
    });

    // Dividing by zero value would be NULL, and "—" for a real probability
    // is worse than the unweighted answer.
    expect((await listCompanies(acme)).summary.weightedProbability).toBe(50);
  });

  it("counts the never-touched among the quiet", async () => {
    await asOrg(acme, async (tx) => {
      const never = await company(tx, acme, "Never");
      const quiet = await company(tx, acme, "Quiet");
      const fresh = await company(tx, acme, "Fresh");
      await activity(tx, acme, quiet, 45);
      await activity(tx, acme, fresh, 2);
      return [never, quiet, fresh];
    });

    // Null is the quietest of all. Counting only `days > 30` would leave out
    // precisely the accounts most in need of a call.
    expect((await listCompanies(acme)).summary.quiet).toBe(2);
  });

  it("describes the whole matched set when the page is truncated", async () => {
    await asOrg(acme, async (tx) => {
      for (const [name, value] of [
        ["A", 100],
        ["B", 200],
        ["C", 300],
        ["D", 400],
        ["E", 500],
      ] as const) {
        const id = await company(tx, acme, name);
        await deal(tx, acme, id, stage("Demo"), value * K, 50);
      }
    });

    const { rows, matched, summary } = await listCompanies(acme, { limit: 2 });

    /*
     * This is the reason the filters and the totals both moved into the
     * query. The page is two rows; the pipeline is one and a half million
     * across five accounts. Reducing the rows in hand would have reported
     * $900,000 and called it the pipeline.
     */
    expect(rows.map((r) => r.name)).toEqual(["E", "D"]);
    expect(matched).toBe(5);
    expect(summary.pipelineMinor).toBe(1500 * K);
    expect(summary.openDeals).toBe(5);
    expect(summary.largestPipelineMinor).toBe(500 * K);
  });

  it("never returns more than the cap, whatever it is asked for", async () => {
    await asOrg(acme, (tx) => company(tx, acme, "Only"));

    // The clamp, so `limit` cannot be used to lift the bound it exists under.
    const { rows } = await listCompanies(acme, { limit: 10_000 });

    expect(rows).toHaveLength(1);
  });

  it("is all zeros when nothing matches", async () => {
    await asOrg(acme, (tx) => company(tx, acme, "Northwind", rep));

    const { rows, matched, summary } = await listCompanies(acme, {
      unassignedOwner: true,
    });

    // No rows means no window aggregates to read off, which has to come back
    // as zero rather than NaN.
    expect(rows).toEqual([]);
    expect(matched).toBe(0);
    expect(summary).toEqual({
      pipelineMinor: 0,
      openDeals: 0,
      weightedProbability: 0,
      largestPipelineMinor: 0,
      unassigned: 0,
      quiet: 0,
    });
  });
});

describe("tenancy", () => {
  it("counts and totals only this organisation", async () => {
    await asOrg(acme, async (tx) => {
      const mine = await company(tx, acme, "Mine");
      await deal(tx, acme, mine, stage("Demo"), 100 * K, 50);
    });
    await asOrg(other, async (tx) => {
      const theirs = await company(tx, other, "Theirs");
      const otherStages = await listOpenStages(other);
      await deal(tx, other, theirs, otherStages[0]!, 900 * K, 50);
    });

    const { rows, matched, summary } = await listCompanies(acme);

    expect(rows.map((r) => r.name)).toEqual(["Mine"]);
    expect(matched).toBe(1);
    // The window aggregates run inside the same policy as the rows, so a
    // neighbour's pipeline cannot leak through a total.
    expect(summary.pipelineMinor).toBe(100 * K);
  });

  it("leaves out an archived account", async () => {
    await asOrg(acme, async (tx) => {
      const gone = await company(tx, acme, "Gone");
      await tx`UPDATE companies SET deleted_at = now() WHERE id = ${gone}`;
      await company(tx, acme, "Here");
    });

    const { rows, matched } = await listCompanies(acme);

    expect(rows.map((r) => r.name)).toEqual(["Here"]);
    expect(matched).toBe(1);
  });
});
