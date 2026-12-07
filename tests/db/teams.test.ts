import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  addTeamMember,
  archiveTeam,
  createTeam,
  listTeams,
  removeTeamMember,
  teamBySlug,
} from "@/lib/db/teams";
import { listOpenStages } from "@/lib/db/org";

/**
 * Teams.
 *
 * A team is a grouping, not a tenancy — so the things worth defending are
 * the ones groupings get wrong: a member counted once per deal they own, a
 * name collision that loses a race, somebody added who is not in the
 * organisation at all, and a removal that cannot be undone.
 */

let acme: number;
let acmeUser: number;
let rival: number;
let rivalUser: number;
let openStage: number;
let pipeline: number;
let company: number;

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  acmeUser = Number(a!.user_id);

  const [r] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival Rep')`;
  rival = Number(r!.org_id);
  rivalUser = Number(r!.user_id);

  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  const stage = (await listOpenStages(acme))[0]!;
  openStage = stage.id;
  const [p] = await asOrg(acme, (tx) => tx<{ pipeline_id: string }[]>`
    SELECT pipeline_id FROM pipeline_stages WHERE id = ${openStage}`);
  pipeline = Number(p!.pipeline_id);

  const [c] = await asOrg(acme, (tx) => tx<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${acme}, 'Northwind') RETURNING id`);
  company = Number(c!.id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

async function openDeal(valueMinor: number, ownerId: number) {
  await asOrg(acme, (tx) => tx`
    INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, owner_id,
                       name, value_minor, probability)
    VALUES (${acme}, ${company}, ${pipeline}, ${openStage}, ${ownerId},
            'Deal', ${valueMinor}, 50)`);
}

describe("creating a team", () => {
  it("gives it a slug derived from the name", async () => {
    const { slug } = await createTeam(acme, acmeUser, "Strategic AEs");
    expect(slug).toBe("strategic-aes");

    const [team] = await listTeams(acme);
    expect(team).toMatchObject({ name: "Strategic AEs", slug: "strategic-aes", members: 0 });
  });

  it("suffixes rather than failing when the slug is taken", async () => {
    // The lesson from 0018: the index decides, so the insert is what gets
    // retried. Two people naming a team the same thing both succeed.
    const first = await createTeam(acme, acmeUser, "Enterprise");
    const second = await createTeam(acme, acmeUser, "Enterprise");

    expect(first.slug).toBe("enterprise");
    expect(second.slug).toBe("enterprise-2");
    expect((await listTeams(acme)).map((t) => t.slug).sort()).toEqual([
      "enterprise",
      "enterprise-2",
    ]);
  });

  it("keeps a suffixed slug inside the shape the column allows", async () => {
    const long = "a".repeat(60);
    await createTeam(acme, acmeUser, long);
    const { slug } = await createTeam(acme, acmeUser, long);

    expect(slug).toBe(`${"a".repeat(44)}-2`);
    expect(slug.length).toBeLessThanOrEqual(50);
  });

  it("falls back for a name with nothing sluggable in it", async () => {
    const { slug } = await createTeam(acme, acmeUser, "!!!");
    expect(slug).toBe("team");
  });

  it("raises one notification, and keeps it in this organisation", async () => {
    await createTeam(acme, acmeUser, "Strategic AEs");

    const mine = await asOrg(acme, (tx) => tx<{ message: string }[]>`
      SELECT message FROM notifications`);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.message).toBe("created the team Strategic AEs");

    const theirs = await asOrg(rival, (tx) => tx<{ message: string }[]>`
      SELECT message FROM notifications`);
    expect(theirs).toEqual([]);
  });
});

describe("team membership", () => {
  it("adds somebody and reports them on the team", async () => {
    const { id, slug } = await createTeam(acme, acmeUser, "Strategic AEs");
    expect(await addTeamMember(acme, id, acmeUser)).toBe(true);

    const detail = await teamBySlug(acme, slug);
    expect(detail!.people.map((p) => p.name)).toEqual(["Acme Rep"]);
    expect(detail!.members).toBe(1);
    // The organisation role, not a team one: being on a team grants nothing.
    expect(detail!.people[0]!.role).toBe("owner");
  });

  it("is idempotent", async () => {
    const { id, slug } = await createTeam(acme, acmeUser, "Team");
    await addTeamMember(acme, id, acmeUser);
    await addTeamMember(acme, id, acmeUser);

    expect((await teamBySlug(acme, slug))!.members).toBe(1);
  });

  it("refuses somebody who is not in this organisation", async () => {
    const { id, slug } = await createTeam(acme, acmeUser, "Team");
    // The foreign key to `users` would accept them; membership is what
    // decides, which is the trap the company owner picker fell into.
    expect(await addTeamMember(acme, id, rivalUser)).toBe(false);
    expect((await teamBySlug(acme, slug))!.members).toBe(0);
  });

  it("removes somebody without losing that they were there", async () => {
    const { id, slug } = await createTeam(acme, acmeUser, "Team");
    await addTeamMember(acme, id, acmeUser);
    expect(await removeTeamMember(acme, id, acmeUser)).toBe(true);

    expect((await teamBySlug(acme, slug))!.members).toBe(0);

    // The row is still there, which is what makes "who was on this team in
    // March" answerable.
    const rows = await migrator<{ deleted_at: string | null }[]>`
      SELECT deleted_at FROM team_members WHERE team_id = ${id}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.deleted_at).not.toBeNull();
  });

  it("revives the same row when somebody is added back", async () => {
    const { id, slug } = await createTeam(acme, acmeUser, "Team");
    await addTeamMember(acme, id, acmeUser);
    await removeTeamMember(acme, id, acmeUser);
    await addTeamMember(acme, id, acmeUser);

    expect((await teamBySlug(acme, slug))!.members).toBe(1);
    const rows = await migrator<{ id: string }[]>`
      SELECT id FROM team_members WHERE team_id = ${id}`;
    // One row, not two — the partial index only covers the living, so a
    // second insert would have been allowed and would misreport the past.
    expect(rows).toHaveLength(1);
  });

  it("reports a removal of somebody who was never there as nothing done", async () => {
    const { id } = await createTeam(acme, acmeUser, "Team");
    expect(await removeTeamMember(acme, id, acmeUser)).toBe(false);
  });
});

describe("the figures on a team", () => {
  it("counts a member once however many deals they own", async () => {
    // The fan-out: joining deals without aggregating first would report
    // three members and treble the pipeline.
    const { id, slug } = await createTeam(acme, acmeUser, "Team");
    await addTeamMember(acme, id, acmeUser);
    for (const value of [100_00, 200_00, 300_00]) await openDeal(value, acmeUser);

    const detail = await teamBySlug(acme, slug);
    expect(detail!.members).toBe(1);
    expect(detail!.openDeals).toBe(3);
    expect(detail!.pipelineMinor).toBe(600_00);

    const [summary] = await listTeams(acme);
    expect(summary).toMatchObject({ members: 1, openDeals: 3, pipelineMinor: 600_00 });
  });

  it("leaves closed deals out of the open pipeline", async () => {
    const { id, slug } = await createTeam(acme, acmeUser, "Team");
    await addTeamMember(acme, id, acmeUser);
    await openDeal(500_00, acmeUser);
    await asOrg(acme, (tx) => tx`UPDATE deals SET closed_at = now()`);

    expect((await teamBySlug(acme, slug))!.pipelineMinor).toBe(0);
  });
});

describe("isolation", () => {
  it("does not show another organisation's teams", async () => {
    await createTeam(acme, acmeUser, "Strategic AEs");
    expect(await listTeams(rival)).toEqual([]);
    expect(await teamBySlug(rival, "strategic-aes")).toBeNull();
  });

  it("lets both organisations use the same team name", async () => {
    const mine = await createTeam(acme, acmeUser, "Enterprise");
    const theirs = await createTeam(rival, rivalUser, "Enterprise");
    // Uniqueness is per organisation, so neither has to know the other exists.
    expect(mine.slug).toBe("enterprise");
    expect(theirs.slug).toBe("enterprise");
  });
});

describe("archiving a team", () => {
  it("takes it off the list and frees its slug", async () => {
    const { id } = await createTeam(acme, acmeUser, "Enterprise");
    expect(await archiveTeam(acme, id)).toBe("archived");
    expect(await listTeams(acme)).toEqual([]);

    const again = await createTeam(acme, acmeUser, "Enterprise");
    expect(again.slug).toBe("enterprise");
  });

  it("refuses while the team has a sprint in progress", async () => {
    const { id } = await createTeam(acme, acmeUser, "Delivery");
    await migrator`
      INSERT INTO sprints (org_id, team_id, name, goal, starts_on, ends_on, status)
      VALUES (${acme}, ${id}, 'Week 46', 'Ship it', current_date, current_date + 7, 'active')`;

    // Archiving mid-sprint would leave a live commitment on the weekly review
    // that belongs to a team nobody can open.
    expect(await archiveTeam(acme, id)).toBe("active-sprint");
    expect(await listTeams(acme)).toHaveLength(1);
  });

  it("says so when the team is already gone", async () => {
    const { id } = await createTeam(acme, acmeUser, "Pilot");
    expect(await archiveTeam(acme, id)).toBe("archived");
    expect(await archiveTeam(acme, id)).toBe("not-found");
  });
});
