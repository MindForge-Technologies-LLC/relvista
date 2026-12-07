import "server-only";
import type { Tx } from "@/lib/db/client";

export type DealChange = {
  id: string;
  oldStageId: string;
  newStageId: string;
  oldStageName: string;
  newStageName: string;
  oldExpectedClose: string | null;
  newExpectedClose: string | null;
  actorName: string | null;
  changedAt: Date;
};

export async function dealChanges(tx: Tx, dealId: number) {
  const { rows } = await tx.query<DealChange>(
    `SELECT h.id, h.old_stage_id AS "oldStageId", h.new_stage_id AS "newStageId",
            h.old_stage_name AS "oldStageName", h.new_stage_name AS "newStageName",
            to_char(h.old_expected_close, 'YYYY-MM-DD') AS "oldExpectedClose",
            to_char(h.new_expected_close, 'YYYY-MM-DD') AS "newExpectedClose",
            u.name AS "actorName", h.changed_at AS "changedAt"
       FROM deal_changes h LEFT JOIN users u ON u.id = h.actor_id
      WHERE h.deal_id = $1 ORDER BY h.id DESC LIMIT 50`, [dealId],
  );
  return rows;
}
