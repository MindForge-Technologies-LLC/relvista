import "server-only";
import { withOrg } from "./client";

/**
 * A small fictional pipeline for a workspace's first day.
 *
 * An empty CRM cannot show anybody what it is for. This loads five accounts
 * with the situations the product exists to surface — a deal past its close
 * date, one with no date, one postponed twice, one with an overdue next step,
 * and a won deal coming up for renewal — so the board, the forecast and the
 * weekly review all have something true to say within a minute of signing up.
 *
 * Three rules it keeps:
 *
 *  - **Only into an empty workspace.** Sample accounts mixed into real ones
 *    would corrupt the very totals the product is selling. The check and the
 *    insert share a transaction and an advisory lock, so a double click
 *    cannot load it twice.
 *  - **All or nothing.** One transaction. A half-loaded demo is worse than
 *    none, because it looks like a bug in the product rather than in the demo.
 *  - **Removable, by archive.** Everything hangs off accounts flagged
 *    `is_sample`; removing archives those accounts and what belongs to them.
 *    Nothing is deleted — the runtime cannot delete — and the history the
 *    sample wrote stays written, but the activity feed stops listing it.
 *
 * The names are the landing page's own demo companies, so the product a
 * person tries is recognisably the one they were shown.
 */
const TODAY =
  "(now() AT TIME ZONE (SELECT timezone FROM organisations LIMIT 1))::date";

export async function sampleDataState(org: number) {
  return withOrg(
    org,
    async (tx) =>
      (
        await tx.query<{ present: boolean; empty: boolean }>(
          `SELECT EXISTS (SELECT 1 FROM companies WHERE is_sample AND deleted_at IS NULL) AS present,
                  NOT EXISTS (SELECT 1 FROM companies WHERE deleted_at IS NULL) AS empty`,
        )
      ).rows[0]!,
  );
}

type Result = { ok: true } | { ok: false; error: string };

export async function loadSampleData(
  org: number,
  actor: number,
): Promise<Result> {
  return withOrg(
    org,
    async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `sample-data:${org}`,
      ]);
      const live = await tx.query(
        "SELECT 1 FROM companies WHERE deleted_at IS NULL LIMIT 1",
      );
      if (live.rowCount)
        return {
          ok: false as const,
          error:
            "Sample data is for an empty workspace. This one already has accounts.",
        };
      const stages = (
        await tx.query<{
          id: string;
          pipeline_id: string;
          outcome: string;
          probability: number;
        }>(
          `SELECT s.id, s.pipeline_id, s.outcome, s.probability
             FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
            WHERE p.deleted_at IS NULL AND s.deleted_at IS NULL
              AND p.id = (SELECT id FROM pipelines WHERE deleted_at IS NULL ORDER BY position, id LIMIT 1)
            ORDER BY s.position`,
        )
      ).rows;
      const open = stages.filter((s) => s.outcome === "open");
      const won = stages.find((s) => s.outcome === "won");
      if (open.length === 0 || !won)
        return {
          ok: false as const,
          error: "This workspace has no pipeline to put sample deals in.",
        };
      // Spread across whatever open stages this pipeline has, so a workspace
      // that has already renamed or trimmed its stages still gets a board.
      const stage = (n: number) => open[Math.min(n, open.length - 1)]!;

      async function company(name: string, segment: string, domain: string) {
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO companies (org_id, name, segment, domain, owner_id, is_sample)
           VALUES ($1, $2, $3, $4, $5, true) RETURNING id`,
          [org, name, segment, domain, actor],
        );
        return rows[0]!.id;
      }
      async function contact(
        companyId: string,
        name: string,
        title: string,
        email: string,
      ) {
        await tx.query(
          `INSERT INTO contacts (org_id, company_id, name, title, email, is_primary)
           VALUES ($1, $2, $3, $4, $5, true)`,
          [org, companyId, name, title, email],
        );
      }
      async function deal(
        companyId: string,
        name: string,
        valueMinor: number,
        at: (typeof stages)[number],
        closeOffset: number | null,
      ) {
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, owner_id, name,
                              value_minor, probability, expected_close, closed_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
                   CASE WHEN $9::int IS NULL THEN NULL ELSE ${TODAY} + $9::int END,
                   CASE WHEN $10 THEN now() - interval '20 days' END)
           RETURNING id`,
          [
            org,
            companyId,
            at.pipeline_id,
            at.id,
            actor,
            name,
            valueMinor,
            at.probability,
            closeOffset,
            at.outcome !== "open",
          ],
        );
        return rows[0]!.id;
      }
      async function task(
        companyId: string,
        dealId: string,
        title: string,
        dueOffset: number,
      ) {
        await tx.query(
          `INSERT INTO tasks (org_id, company_id, deal_id, title, assignee_id, created_by, due_on)
           VALUES ($1, $2, $3, $4, $5, $5, ${TODAY} + $6::int)`,
          [org, companyId, dealId, title, actor, dueOffset],
        );
      }

      const forma = await company("Forma Studio", "SMB", "formastudio.example");
      const northstar = await company(
        "Northstar",
        "Mid-Market",
        "northstar.example",
      );
      const layers = await company("Layers", "SMB", "layers.example");
      const orbit = await company(
        "Orbit Works",
        "Enterprise",
        "orbitworks.example",
      );
      const goodkind = await company("Goodkind", "SMB", "goodkind.example");

      await contact(forma, "Jamie Chen", "Founder", "jamie@formastudio.example");
      await contact(
        northstar,
        "Priya Nair",
        "Head of Product",
        "priya@northstar.example",
      );
      await contact(
        orbit,
        "Tom Okafor",
        "Operations Director",
        "tom@orbitworks.example",
      );
      await contact(
        goodkind,
        "Lena Fischer",
        "Managing Partner",
        "lena@goodkind.example",
      );

      // On track, with an owned next step: what "fine" looks like.
      const refresh = await deal(
        forma,
        "Website & brand refresh",
        1_800_000,
        stage(0),
        14,
      );
      await task(forma, refresh, "Book discovery call", 2);
      // No close date: shown on the forecast rather than dropped from it.
      await deal(northstar, "Customer portal", 3_200_000, stage(1), null);
      // Past its close date, and the next step is overdue too.
      const growth = await deal(
        layers,
        "Growth partnership",
        2_400_000,
        stage(2),
        -6,
      );
      await task(layers, growth, "Send revised proposal", -1);
      // Postponed twice. The two updates are what write the slippage history:
      // `deal_changes` is filled by a trigger and cannot be inserted into.
      const commerce = await deal(
        orbit,
        "Commerce platform",
        4_600_000,
        stage(3),
        3,
      );
      await tx.query(
        `UPDATE deals SET expected_close = ${TODAY} + 17 WHERE id = $1`,
        [commerce],
      );
      await tx.query(
        `UPDATE deals SET expected_close = ${TODAY} + 31 WHERE id = $1`,
        [commerce],
      );
      // Won, and renewing inside the reminder window.
      const discovery = await deal(
        goodkind,
        "Product discovery",
        1_200_000,
        won,
        null,
      );
      await tx.query(
        `UPDATE deals SET renewal_on = ${TODAY} + 25 WHERE id = $1`,
        [discovery],
      );

      await tx.query(
        `INSERT INTO activities (org_id, company_id, deal_id, user_id, kind, subject, body)
         VALUES ($1, $2, $3, $4, 'call', 'Intro call with Jamie Chen',
                 'Sample entry. Wants the new site live before their spring launch; budget agreed in principle.'),
                ($1, $5, $6, $4, 'meeting', 'Scope review with Tom Okafor',
                 'Sample entry. Procurement needs two more weeks, so the close date moved again.')`,
        [org, forma, refresh, actor, orbit, commerce],
      );
      return { ok: true as const };
    },
    actor,
  );
}

export async function removeSampleData(
  org: number,
  actor: number,
): Promise<Result> {
  return withOrg(
    org,
    async (tx) => {
      const sample = "(SELECT id FROM companies WHERE is_sample)";
      // Children first is not required — these are archives, not deletes —
      // but everything goes in one transaction so the sample never half-leaves.
      await tx.query(
        `UPDATE tasks SET deleted_at = now()
          WHERE deleted_at IS NULL
            AND (company_id IN ${sample}
                 OR deal_id IN (SELECT id FROM deals WHERE company_id IN ${sample}))`,
      );
      await tx.query(
        `UPDATE deals SET deleted_at = now()
          WHERE deleted_at IS NULL AND company_id IN ${sample}`,
      );
      await tx.query(
        `UPDATE contacts SET deleted_at = now()
          WHERE deleted_at IS NULL AND company_id IN ${sample}`,
      );
      const removed = await tx.query(
        "UPDATE companies SET deleted_at = now() WHERE is_sample AND deleted_at IS NULL",
      );
      return removed.rowCount
        ? { ok: true as const }
        : { ok: false as const, error: "There is no sample data to remove." };
    },
    actor,
  );
}
