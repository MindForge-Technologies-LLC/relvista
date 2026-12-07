import "server-only";
import { dealChanges, type DealChange } from "@/lib/db/deal-history";
import { withOrg } from "@/lib/db/client";
import { insertNotification } from "@/lib/db/notifications";

/**
 * The pipeline board: stages across, deals down.
 *
 * ## Stages come from the database, not a constant
 *
 * `app_seed_default_pipeline` gives every organisation seven stages, and a
 * team can rename them or add their own. So the columns are read, and nothing
 * here assumes a count, an order or a name. `outcome` — open, won or lost —
 * is what the board reads to decide whether a column closes a deal, because
 * "Closed Lost" is not the last stage on every team's board and a board that
 * guesses from position gets it wrong.
 *
 * ## Why the cards are capped and the totals are not
 *
 * A column header has to show the real count and the real sum: a board that
 * says "12 deals, $400k" when there are 300 is worse than one that says
 * nothing. But rendering 300 cards in a column nobody scrolls is how a board
 * becomes slow on the accounts that matter most.
 *
 * So the aggregates are window functions over every deal in the stage, and
 * the cards are the top `CARDS_PER_STAGE` by value from the same pass. One
 * statement, one snapshot — the count in the header can never disagree with
 * the cards beneath it, which is what two separate queries would eventually
 * do while somebody was dragging.
 */

/**
 * How many cards a column renders. The header still reports the true total,
 * and a truncated column says how many it is not showing.
 */
export const CARDS_PER_STAGE = 50;

export type BoardStage = {
  id: number;
  name: string;
  position: number;
  /** The default a deal inherits on arriving here. 0–100. */
  probability: number;
  outcome: "open" | "won" | "lost";
  /** Every deal in the stage, not just the rendered ones. */
  deals: number;
  valueMinor: number;
  /** Sum of value × probability. The number a forecast is actually made of. */
  weightedMinor: number;
};

export type BoardDeal = {
  id: number;
  stageId: number;
  name: string;
  valueMinor: number;
  currency: string;
  probability: number;
  expectedClose: string | null;
  closedAt: Date | null;
  companyId: number;
  companyName: string;
  companyLogo: string | null;
  ownerId: number | null;
  ownerName: string | null;
  ownerAvatar: string | null;
};

export type Board = {
  pipelineId: number;
  pipelineName: string;
  stages: BoardStage[];
  deals: BoardDeal[];
};

type DbStage = {
  id: string;
  name: string;
  position: number;
  probability: number;
  outcome: string;
};

type DbDeal = {
  id: string;
  stage_id: string;
  name: string;
  value_minor: string;
  currency: string;
  probability: number;
  expected_close: string | Date | null;
  closed_at: Date | null;
  company_id: string;
  company_name: string;
  company_logo: string | null;
  owner_id: string | null;
  owner_name: string | null;
  owner_avatar: string | null;
  /*
   * All three arrive as strings. `count` and `sum` over a bigint return
   * bigint and numeric, which `pg` hands back as text rather than risk
   * silently rounding a value past 2^53 — so they are converted explicitly
   * below. Typing them as numbers here is how `stage.deals` came back as
   * "55" and only a test noticed.
   */
  stage_deals: string;
  stage_value_minor: string;
  stage_weighted_minor: string;
};

/** `expected_close` is a date column; `pg` may hand back a Date or a string. */
function isoDate(value: string | Date | null) {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}

/**
 * The board for an organisation's default pipeline.
 *
 * Returns null when the organisation has no pipeline. That should not happen
 * — sign-up seeds one and migration 0007 repaired the accounts created while
 * that was broken — but an empty board is a real state to render rather than
 * a crash, and distinguishing "no pipeline" from "no deals" is the difference
 * between a setup prompt and an empty column.
 */
export async function loadBoard(
  orgId: number,
  wantedPipelineId?: number,
): Promise<Board | null> {
  return withOrg(orgId, async (tx) => {
    /*
     * A named pipeline, or the default.
     *
     * The id is matched inside the scoped query rather than trusted, so a
     * pipeline belonging to another organisation simply does not match and
     * the caller gets null — the same answer as asking for one that was
     * deleted. Falling back to the default here instead would quietly show
     * somebody a different board than the URL asked for.
     */
    const pipeline =
      wantedPipelineId === undefined
        ? await tx.query<{ id: string; name: string }>(
            `SELECT id, name FROM pipelines
              WHERE deleted_at IS NULL
              ORDER BY is_default DESC, position, id
              LIMIT 1`,
          )
        : await tx.query<{ id: string; name: string }>(
            `SELECT id, name FROM pipelines
              WHERE id = $1 AND deleted_at IS NULL`,
            [wantedPipelineId],
          );
    const row = pipeline.rows[0];
    if (!row) return null;

    const pipelineId = Number(row.id);

    const stages = await tx.query<DbStage>(
      `SELECT id, name, position, probability, outcome
         FROM pipeline_stages
        WHERE pipeline_id = $1 AND deleted_at IS NULL
        ORDER BY position, id`,
      [pipelineId],
    );

    const deals = await tx.query<DbDeal>(
      `
      WITH board AS (
        SELECT d.id, d.stage_id, d.name, d.value_minor, d.currency, d.probability,
               d.expected_close, d.closed_at, d.company_id, d.owner_id
          FROM deals d
         WHERE d.pipeline_id = $1 AND d.deleted_at IS NULL
      ),
      ranked AS (
        SELECT b.*,
               count(*)           OVER w AS stage_deals,
               sum(b.value_minor) OVER w AS stage_value_minor,
               -- value × probability, back down to minor units. Integer, so
               -- the forecast cannot drift the way a float sum does.
               round(sum(b.value_minor * b.probability) OVER w / 100.0)
                                         AS stage_weighted_minor,
               row_number() OVER (PARTITION BY b.stage_id
                                  ORDER BY b.value_minor DESC, b.id) AS rank
          FROM board b
        WINDOW w AS (PARTITION BY b.stage_id)
      )
      SELECT r.id, r.stage_id, r.name, r.value_minor, r.currency, r.probability,
             r.expected_close, r.closed_at,
             r.company_id, c.name AS company_name, c.logo_url AS company_logo,
             r.owner_id, u.name AS owner_name, u.avatar_url AS owner_avatar,
             r.stage_deals, r.stage_value_minor, r.stage_weighted_minor
        FROM ranked r
        JOIN companies c ON c.id = r.company_id
        LEFT JOIN users u ON u.id = r.owner_id
       WHERE r.rank <= $2
       ORDER BY r.stage_id, r.rank`,
      [pipelineId, CARDS_PER_STAGE],
    );

    /*
     * The aggregates ride along on every card, so they are read off the first
     * row of each stage. A stage with no deals has no row and therefore no
     * entry here, which is why the fallback below is zeros rather than an
     * error — an empty column is a legitimate column.
     */
    const totals = new Map<string, DbDeal>();
    for (const deal of deals.rows) {
      if (!totals.has(deal.stage_id)) totals.set(deal.stage_id, deal);
    }

    return {
      pipelineId,
      pipelineName: row.name,
      stages: stages.rows.map((stage) => {
        const total = totals.get(stage.id);
        return {
          id: Number(stage.id),
          name: stage.name,
          position: stage.position,
          probability: stage.probability,
          outcome: stage.outcome as BoardStage["outcome"],
          deals: Number(total?.stage_deals ?? 0),
          valueMinor: Number(total?.stage_value_minor ?? 0),
          weightedMinor: Number(total?.stage_weighted_minor ?? 0),
        };
      }),
      deals: deals.rows.map((deal) => ({
        id: Number(deal.id),
        stageId: Number(deal.stage_id),
        name: deal.name,
        valueMinor: Number(deal.value_minor),
        currency: deal.currency,
        probability: deal.probability,
        expectedClose: isoDate(deal.expected_close),
        closedAt: deal.closed_at,
        companyId: Number(deal.company_id),
        companyName: deal.company_name,
        companyLogo: deal.company_logo,
        ownerId: deal.owner_id === null ? null : Number(deal.owner_id),
        ownerName: deal.owner_name,
        ownerAvatar: deal.owner_avatar,
      })),
    };
  });
}

export type MoveResult =
  | { ok: true; dealName: string; from: string; to: string }
  | {
      ok: false;
      reason: "not-found" | "wrong-pipeline" | "unchanged" | "read-only";
    };

/**
 * Moves a deal to another stage, and records that it happened.
 *
 * ## What the caller is allowed to decide
 *
 * Two ids, and nothing else. The organisation comes from the session, the
 * deal's current stage and probability are re-read here, and the target stage
 * is verified to belong to the deal's own pipeline. A caller cannot supply
 * the row's contents, its owner or its tenant — the three things a forged
 * POST would want to supply.
 *
 * Row-level security is the second half of that: a deal id from another
 * organisation matches nothing, so it returns `not-found` rather than moving
 * somebody else's deal. The `wrong-pipeline` check is the part RLS cannot do,
 * because both pipelines can legitimately belong to this organisation.
 *
 * ## The probability rule
 *
 * A stage carries a default probability and a deal can override it. Moving
 * stages therefore updates the probability only when the deal still sits on
 * its old stage's default — an untouched deal follows the board, and a rep
 * who has deliberately set 35% on a deal keeps it. Overwriting that would
 * quietly discard a judgement call and change the forecast.
 *
 * ## closed_at
 *
 * Set when a deal first reaches a stage whose outcome is won or lost, cleared
 * when it is reopened, and left alone when it moves between two closed stages
 * — the deal closed once, and a correction to the outcome is not a second
 * close.
 *
 * ## The log
 *
 * One `activities` row per move. That table is append-only by withheld
 * privilege — `crm_app` has SELECT and INSERT and nothing else — so the
 * history of a deal cannot be tidied up afterwards.
 */
export async function moveDeal(
  orgId: number,
  userId: number,
  dealId: number,
  stageId: number,
): Promise<MoveResult> {
  if (!Number.isInteger(dealId) || !Number.isInteger(stageId)) {
    return { ok: false, reason: "not-found" };
  }

  return withOrg(
    orgId,
    async (tx) => {
      const current = await tx.query<{
        id: string;
        name: string;
        company_id: string;
        pipeline_id: string;
        stage_id: string;
        probability: number;
        closed_at: Date | null;
        stage_name: string;
        stage_probability: number;
        stage_outcome: string;
      }>(
        `SELECT d.id, d.name, d.company_id, d.pipeline_id, d.stage_id,
                d.probability, d.closed_at,
                s.name AS stage_name, s.probability AS stage_probability,
                s.outcome AS stage_outcome
           FROM deals d
           JOIN pipeline_stages s ON s.id = d.stage_id
          WHERE d.id = $1 AND d.deleted_at IS NULL FOR UPDATE OF d`,
        [dealId],
      );

      const deal = current.rows[0];
      if (!deal) return { ok: false, reason: "not-found" } as const;
      if (deal.stage_id === String(stageId)) {
        return { ok: false, reason: "unchanged" } as const;
      }

      const target = await tx.query<{
        id: string;
        name: string;
        probability: number;
        outcome: string;
      }>(
        `SELECT id, name, probability, outcome
           FROM pipeline_stages
          WHERE id = $1 AND pipeline_id = $2 AND deleted_at IS NULL`,
        [stageId, deal.pipeline_id],
      );

      const stage = target.rows[0];
      if (!stage) return { ok: false, reason: "wrong-pipeline" } as const;

      // Follows the board only if nobody has overridden it. See the header.
      const probability =
        deal.probability === deal.stage_probability
          ? stage.probability
          : deal.probability;

      const wasClosed = deal.stage_outcome !== "open";
      const willClose = stage.outcome !== "open";
      const closedAt = willClose
        ? wasClosed
          ? deal.closed_at
          : new Date()
        : null;

      await tx.query(
        `UPDATE deals
            SET stage_id = $1, probability = $2, closed_at = $3, updated_at = now()
          WHERE id = $4`,
        [stageId, probability, closedAt, dealId],
      );

      /*
       * Both ids are set because `activities` requires at least one of
       * company, contact or deal, and a move is a fact about both: it belongs
       * in the deal's history and in the account's activity feed.
       */
      await tx.query(
        `INSERT INTO activities (org_id, company_id, deal_id, user_id, kind, subject)
         VALUES ($1, $2, $3, $4, 'note', $5)`,
        [
          orgId,
          deal.company_id,
          dealId,
          userId,
          `Moved to ${stage.name} from ${deal.stage_name}`,
        ],
      );

      /*
       * Told to the whole organisation, inside the same transaction as the
       * move. A notification that survived a rolled-back move would be a lie.
       *
       * Only when a deal closes: every stage change would make the bell
       * useless within a day, and "won" and "lost" are the two a team
       * actually wants to hear about without asking.
       */
      if (willClose) {
        await insertNotification(tx, orgId, {
          kind: "stage",
          actorId: userId,
          companyId: Number(deal.company_id),
          dealId: dealId,
          message:
            stage.outcome === "won"
              ? `won ${deal.name}`
              : `marked ${deal.name} as ${stage.name}`,
        });
      }

      return {
        ok: true,
        dealName: deal.name,
        from: deal.stage_name,
        to: stage.name,
      } as const;
    },
    userId,
  );
}

/*------------------------------------------------------------------------
 * Creating and editing a deal
 *
 * The board could move a deal between stages and nothing else. There was no
 * way to add one — deals existed only as a side effect of the New Company
 * form — and a card was not clickable, so a value typed wrong at creation
 * stayed wrong, a close date could never be set, and reassigning a deal
 * meant editing the database by hand.
 *
 * Stage changes still go through `moveDeal` rather than through the patch
 * below. It owns three rules that are easy to get subtly wrong — inherit the
 * stage's probability only when the deal has not overridden it, stamp
 * `closed_at` on the first close and not the second, log the move — and two
 * code paths for one change is how those rules start to disagree.
 *----------------------------------------------------------------------*/

export type NewDealInput = {
  companyId: number;
  stageId: number;
  name: string;
  /** Minor units, converted at the edge. */
  valueMinor: number;
  probability: number;
  expectedClose: string | null;
  ownerId: number | null;
};

export type DealWriteResult =
  | { ok: true; dealId: number }
  | { ok: false; reason: "no-company" | "no-stage" | "not-found" | "conflict" };

export async function createDeal(
  orgId: number,
  userId: number,
  input: NewDealInput,
): Promise<DealWriteResult> {
  return withOrg(
    orgId,
    async (tx) => {
      // Both lookups run inside the tenant scope, so another organisation's
      // company or stage simply is not there — the refusal is the policy's,
      // and these two checks are for ids that are this tenant's but deleted.
      const company = await tx.query<{ id: string; name: string }>(
        `SELECT id, name FROM companies WHERE id = $1 AND deleted_at IS NULL`,
        [input.companyId],
      );
      if (!company.rows[0]) return { ok: false, reason: "no-company" } as const;

      const stage = await tx.query<{
        pipeline_id: string;
        probability: number;
        outcome: string;
      }>(
        `SELECT pipeline_id, probability, outcome FROM pipeline_stages
          WHERE id = $1 AND deleted_at IS NULL`,
        [input.stageId],
      );
      if (!stage.rows[0]) return { ok: false, reason: "no-stage" } as const;

      const created = await tx.query<{ id: string }>(
        `INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, owner_id,
                            name, value_minor, currency, probability, expected_close, closed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'USD', $8, $9::date, CASE WHEN $10 THEN now() ELSE NULL END)
         RETURNING id`,
        [
          orgId,
          input.companyId,
          Number(stage.rows[0].pipeline_id),
          input.stageId,
          input.ownerId,
          input.name,
          input.valueMinor,
          input.probability,
          input.expectedClose,
          stage.rows[0].outcome !== "open",
        ],
      );
      const dealId = Number(created.rows[0]!.id);

      await tx.query(
        `INSERT INTO activities (org_id, company_id, deal_id, user_id, kind, subject)
         VALUES ($1, $2, $3, $4, 'note', $5)`,
        [orgId, input.companyId, dealId, userId, `Created ${input.name}`],
      );

      await insertNotification(tx, orgId, {
        kind: "update",
        actorId: userId,
        companyId: input.companyId,
        dealId,
        message: `added ${input.name} to ${company.rows[0].name}`,
      });

      return { ok: true, dealId } as const;
    },
    userId,
  );
}

export type DealPatch = {
  revision: number;
  name: string;
  valueMinor: number;
  probability: number;
  expectedClose: string | null;
  ownerId: number | null;
};

/**
 * Edits the fields a stage change does not own.
 *
 * ## The log says what changed, not that something did
 *
 * "Updated the deal" is a row nobody can learn anything from six weeks
 * later. The old and new values are compared here and the differences are
 * written into the subject, so a deal whose value halved the week before it
 * was lost says so in its own history. Nothing is written when nothing
 * differs — pressing Save on an untouched form should not add to a record
 * other people read.
 */
export async function updateDeal(
  orgId: number,
  userId: number,
  dealId: number,
  patch: DealPatch,
): Promise<DealWriteResult> {
  return withOrg(
    orgId,
    async (tx) => {
      const current = await tx.query<{
        revision: number;
        company_id: string;
        name: string;
        value_minor: string;
        probability: number;
        expected_close: string | Date | null;
        owner_id: string | null;
        owner_name: string | null;
      }>(
        `SELECT d.revision, d.company_id, d.name, d.value_minor, d.probability,
                d.expected_close, d.owner_id, u.name AS owner_name
           FROM deals d
           LEFT JOIN users u ON u.id = d.owner_id
          WHERE d.id = $1 AND d.deleted_at IS NULL FOR UPDATE OF d`,
        [dealId],
      );

      const deal = current.rows[0];
      if (!deal) return { ok: false, reason: "not-found" } as const;

      if (deal.revision !== patch.revision)
        return { ok: false, reason: "conflict" } as const;

      const before = {
        name: deal.name,
        valueMinor: Number(deal.value_minor),
        probability: deal.probability,
        expectedClose: isoDate(deal.expected_close),
        ownerId: deal.owner_id === null ? null : Number(deal.owner_id),
      };

      const changes: string[] = [];
      if (before.name !== patch.name) {
        changes.push(`renamed to ${patch.name}`);
      }
      if (before.valueMinor !== patch.valueMinor) {
        changes.push(
          `value ${formatMinorForLog(before.valueMinor)} → ${formatMinorForLog(patch.valueMinor)}`,
        );
      }
      if (before.probability !== patch.probability) {
        changes.push(
          `probability ${before.probability}% → ${patch.probability}%`,
        );
      }
      if (before.expectedClose !== patch.expectedClose) {
        changes.push(
          patch.expectedClose === null
            ? "close date cleared"
            : `close date ${patch.expectedClose}`,
        );
      }
      if (before.ownerId !== patch.ownerId) {
        changes.push(
          patch.ownerId === null ? "owner cleared" : "owner changed",
        );
      }

      if (changes.length === 0) return { ok: true, dealId } as const;

      await tx.query(
        `UPDATE deals
            SET name = $2, value_minor = $3, probability = $4,
                expected_close = $5::date, owner_id = $6, updated_at = now()
          WHERE id = $1`,
        [
          dealId,
          patch.name,
          patch.valueMinor,
          patch.probability,
          patch.expectedClose,
          patch.ownerId,
        ],
      );

      await tx.query(
        `INSERT INTO activities (org_id, company_id, deal_id, user_id, kind, subject)
         VALUES ($1, $2, $3, $4, 'note', $5)`,
        [
          orgId,
          Number(deal.company_id),
          dealId,
          userId,
          changes.join(", ").slice(0, 200),
        ],
      );

      /*
       * The new owner is told, and only them. A value edit is not news to
       * anybody; being handed a deal is.
       */
      if (
        patch.ownerId !== null &&
        patch.ownerId !== before.ownerId &&
        patch.ownerId !== userId
      ) {
        await insertNotification(tx, orgId, {
          kind: "update",
          userId: patch.ownerId,
          actorId: userId,
          companyId: Number(deal.company_id),
          dealId,
          message: `assigned you ${patch.name}`,
        });
      }

      return { ok: true, dealId } as const;
    },
    userId,
  );
}

/** Whole units with a thousands separator — for an activity subject, not a UI. */
function formatMinorForLog(minor: number) {
  return `$${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export type DealHistoryEntry = {
  id: number;
  subject: string | null;
  occurredAt: Date;
  userName: string | null;
  userAvatar: string | null;
};

export type DealDetail = BoardDeal & {
  revision: number;
  changes: DealChange[];
  stageName: string;
  createdAt: Date;
  history: DealHistoryEntry[];
};

/** How much of a deal's history the panel shows. */
const HISTORY_SHOWN = 20;

/** Null for another organisation's deal and for one that does not exist. */
export async function dealDetail(
  orgId: number,
  dealId: number,
): Promise<DealDetail | null> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<
      DbDeal & { revision: number; stage_name: string; created_at: Date }
    >(
      `SELECT d.id, d.stage_id, d.name, d.value_minor, d.currency, d.probability,
              d.revision, d.expected_close, d.closed_at, d.created_at,
              d.company_id, c.name AS company_name, c.logo_url AS company_logo,
              d.owner_id, u.name AS owner_name, u.avatar_url AS owner_avatar,
              s.name AS stage_name
         FROM deals d
         JOIN companies c ON c.id = d.company_id
         JOIN pipeline_stages s ON s.id = d.stage_id
         LEFT JOIN users u ON u.id = d.owner_id
        WHERE d.id = $1 AND d.deleted_at IS NULL`,
      [dealId],
    );

    const row = rows[0];
    if (!row) return null;

    const history = await tx.query<{
      id: string;
      subject: string | null;
      occurred_at: Date;
      user_name: string | null;
      user_avatar: string | null;
    }>(
      `SELECT a.id, a.subject, a.occurred_at,
              u.name AS user_name, u.avatar_url AS user_avatar
         FROM activities a
         LEFT JOIN users u ON u.id = a.user_id
        WHERE a.deal_id = $1
        ORDER BY a.occurred_at DESC, a.id DESC
        LIMIT $2::int`,
      [dealId, HISTORY_SHOWN],
    );

    return {
      id: Number(row.id),
      stageId: Number(row.stage_id),
      stageName: row.stage_name,
      revision: row.revision,
      name: row.name,
      valueMinor: Number(row.value_minor),
      currency: row.currency,
      probability: row.probability,
      expectedClose: isoDate(row.expected_close),
      closedAt: row.closed_at,
      createdAt: row.created_at,
      companyId: Number(row.company_id),
      companyName: row.company_name,
      companyLogo: row.company_logo,
      ownerId: row.owner_id === null ? null : Number(row.owner_id),
      ownerName: row.owner_name,
      ownerAvatar: row.owner_avatar,
      history: history.rows.map((entry) => ({
        id: Number(entry.id),
        subject: entry.subject,
        occurredAt: entry.occurred_at,
        userName: entry.user_name,
        userAvatar: entry.user_avatar,
      })),
      changes: await dealChanges(tx, dealId),
    };
  });
}
