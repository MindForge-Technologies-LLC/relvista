"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import Button from "@/components/_ui/button";
import { moveDealAction } from "@/app/actions/deals";
import type { CompanyOption } from "@/lib/db/companies";
import type { Board, BoardDeal, MoveResult } from "@/lib/db/deals";
import type { Member } from "@/lib/db/org";
import { formatCompactMinor } from "@/lib/deals";
import DealDetail from "./deal-detail";
import NewDealDialog from "./new-deal-dialog";
import ImportDealsDialog from "./import-deals-dialog";
import {
  BoardLayout,
  BoardHeader,
  BoardColumns,
} from "@/components/_common/board/board-layout";
import StageColumn from "./stage-column";
import PlusIcon from "@/public/assets/images/_common/plus.svg";

/**
 * The pipeline board.
 *
 * ## Optimistic, then true
 *
 * A dropped card moves immediately through `useOptimistic`, and the action it
 * fires calls `refresh()` on the server, which re-renders this route and
 * ships the new rows in the same response. When the transition settles the
 * optimistic state is dropped and the server's version takes over — so a
 * refused move puts the card back by itself, with no reconciliation code to
 * get wrong.
 *
 * ## Where the column figures come from
 *
 * The server caps how many cards a column sends but always reports that
 * stage's true count and value. So:
 *
 *   - a column that received all of its deals derives its header from the
 *     cards on screen, which is what makes the count move the instant a card
 *     is dropped;
 *   - a truncated column prints the server's aggregate, because a figure
 *     derived from 50 of 300 deals would simply be wrong, and a single
 *     in-flight move is not worth being wrong about.
 *
 * Two rules, one line of code, and the number under a column header always
 * describes the whole column rather than the visible part of it.
 */

const REFUSED: Record<Exclude<MoveResult, { ok: true }>["reason"], string> = {
  "not-found": "That deal is no longer available.",
  "wrong-pipeline": "That stage belongs to a different pipeline.",
  unchanged: "",
  "read-only":
    "This workspace is read-only. Ask an owner to renew the subscription in Billing.",
};

function byStage(deals: BoardDeal[]) {
  const map = new Map<number, BoardDeal[]>();
  for (const deal of deals) {
    const list = map.get(deal.stageId);
    if (list) list.push(deal);
    else map.set(deal.stageId, [deal]);
  }
  return map;
}

export default function DealsBoard({
  board,
  canMove,
  companies,
  members,
  initialDealId = null,
}: {
  board: Board;
  canMove: boolean;
  /** Names and ids for the New Deal account picker. */
  companies: CompanyOption[];
  members: Member[];
  initialDealId?: number | null;
}) {
  const [deals, applyMove] = useOptimistic(
    board.deals,
    (current: BoardDeal[], move: { dealId: number; stageId: number }) =>
      current.map((deal) =>
        deal.id === move.dealId ? { ...deal, stageId: move.stageId } : deal,
      ),
  );

  const [, startTransition] = useTransition();
  const [movingId, setMovingId] = useState<number | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [openDealId, setOpenDealId] = useState<number | null>(initialDealId);
  const [adding, setAdding] = useState<{ stageId: number | null } | null>(null);
  const [importing, setImporting] = useState(false);

  // From the server's rows, not the optimistic ones: how many cards each
  // column was actually sent, which is what "hidden" is measured against.
  const sent = useMemo(() => byStage(board.deals), [board.deals]);
  const shown = byStage(deals);

  const totals = board.stages.reduce(
    (acc, stage) => {
      acc.valueMinor += stage.valueMinor;
      if (stage.outcome === "open") acc.weightedMinor += stage.weightedMinor;
      return acc;
    },
    { valueMinor: 0, weightedMinor: 0 },
  );

  function move(dealId: number, stageId: number) {
    setDraggingId(null);

    const deal = deals.find((candidate) => candidate.id === dealId);
    if (deal?.stageId === stageId) return;

    startTransition(async () => {
      applyMove({ dealId, stageId });
      setMovingId(dealId);

      const result = await moveDealAction(dealId, stageId);

      setMovingId(null);
      setMessage(
        result.ok
          ? `${result.dealName} moved from ${result.from} to ${result.to}.`
          : REFUSED[result.reason],
      );
    });
  }

  return (
    <BoardLayout label={`${board.pipelineName} board`}>
      <BoardHeader
        title={board.pipelineName}
        summary={
          <>
            {formatCompactMinor(totals.valueMinor)} open ·{" "}
            {formatCompactMinor(totals.weightedMinor)} weighted
          </>
        }
        actions={
          canMove && (
            <div className="ml-auto flex items-center gap-2">
              <Button href="/opportunities" variant="secondary" size="sm">
                All deals & archive
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setImporting(true)}
              >
                Import CSV
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  setAdding({ stageId: board.stages[0]?.id ?? null })
                }
              >
                <PlusIcon aria-hidden className="size-3" />
                New Deal
              </Button>
            </div>
          )
        }
      />

      {/*
        Announced rather than shown as a toast: the move itself is already
        visible, and what a screen reader needs is the confirmation that it
        landed — or the reason it did not.
      */}
      <p aria-live="polite" className="sr-only">
        {message}
      </p>

      <BoardColumns>
        {board.stages.map((stage) => {
          const columnDeals = shown.get(stage.id) ?? [];
          const hidden = stage.deals - (sent.get(stage.id)?.length ?? 0);

          return (
            <StageColumn
              key={stage.id}
              stage={stage}
              stages={board.stages}
              deals={columnDeals}
              hidden={hidden}
              totals={
                hidden > 0
                  ? {
                      deals: stage.deals,
                      valueMinor: stage.valueMinor,
                      weightedMinor: stage.weightedMinor,
                    }
                  : {
                      deals: columnDeals.length,
                      valueMinor: columnDeals.reduce(
                        (sum, d) => sum + d.valueMinor,
                        0,
                      ),
                      weightedMinor: Math.round(
                        columnDeals.reduce(
                          (sum, d) => sum + d.valueMinor * d.probability,
                          0,
                        ) / 100,
                      ),
                    }
              }
              canMove={canMove}
              movingId={movingId}
              onMove={move}
              onOpenDeal={setOpenDealId}
              onAddDeal={(stageId) => setAdding({ stageId })}
              onDragStart={setDraggingId}
              onDragEnd={() => setDraggingId(null)}
              draggingId={draggingId}
            />
          );
        })}
      </BoardColumns>

      {/*
        Both overlays belong to the board rather than to a column: the deal
        panel is opened from any card, and the dialog is opened from the
        header as well as from each column's plus.
      */}
      <DealDetail
        dealId={openDealId}
        stages={board.stages}
        members={members}
        canEdit={canMove}
        onClose={() => setOpenDealId(null)}
        onMoveStage={(dealId, stageId) => {
          move(dealId, stageId);
          setOpenDealId(null);
        }}
      />

      {importing && (
        <ImportDealsDialog
          pipelineId={board.pipelineId}
          pipelineName={board.pipelineName}
          onClose={() => setImporting(false)}
        />
      )}
      {adding && (
        /*
         * Keyed on the stage so reopening the dialog from a different
         * column starts there, rather than keeping the previous choice —
         * and so a half-filled form is not carried between columns.
         */
        <NewDealDialog
          key={adding.stageId ?? "none"}
          open
          onOpenChange={(next) => !next && setAdding(null)}
          companies={companies}
          stages={board.stages}
          members={members}
          defaultStageId={adding.stageId}
        />
      )}
    </BoardLayout>
  );
}
