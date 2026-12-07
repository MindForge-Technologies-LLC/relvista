"use client";
import Button from "@/components/_ui/button";
import BoardColumn from "@/components/_common/board/board-column";
import type { BoardDeal, BoardStage } from "@/lib/db/deals";
import { formatCompactMinor } from "@/lib/deals";
import DealCard from "./deal-card";
type StageColumnProps = {
  stage: BoardStage;
  stages: BoardStage[];
  deals: BoardDeal[];
  /** How many deals the server left out of this column. See `CARDS_PER_STAGE`. */
  hidden: number;
  /** Figures to print in the header, already resolved by the board. */
  totals: { deals: number; valueMinor: number; weightedMinor: number };
  canMove: boolean;
  movingId: number | null;
  onMove: (dealId: number, stageId: number) => void;
  onOpenDeal: (dealId: number) => void;
  /** Opens the New Deal dialog with this column already chosen. */
  onAddDeal: (stageId: number) => void;
  onDragStart: (dealId: number) => void;
  onDragEnd: () => void;
  draggingId: number | null;
};

const OUTCOME_DOT: Record<BoardStage["outcome"], string> = {
  open: "bg-trend",
  won: "bg-success",
  lost: "bg-danger",
};

export default function StageColumn({
  stage,
  stages,
  deals,
  hidden,
  totals,
  canMove,
  movingId,
  onMove,
  onOpenDeal,
  onAddDeal,
  onDragStart,
  onDragEnd,
  draggingId,
}: StageColumnProps) {
  return (
    <BoardColumn
      title={stage.name}
      count={totals.deals}
      dotClass={OUTCOME_DOT[stage.outcome]}
      summary={
        <>
          <span className="text-foreground">
            {formatCompactMinor(totals.valueMinor)}
          </span>
          {stage.outcome === "open" && (
            <span title="Weighted by win probability">
              · {formatCompactMinor(totals.weightedMinor)} weighted
            </span>
          )}
        </>
      }
      canMove={canMove}
      draggingId={draggingId}
      itemIds={deals.map((d) => d.id)}
      onMove={(id) => onMove(id, stage.id)}
      onAdd={canMove ? () => onAddDeal(stage.id) : undefined}
      addLabel={`New deal in ${stage.name}`}
      emptyLabel={canMove ? "Drop a deal here" : "No deals"}
      hidden={hidden}
    >
      {hidden > 0 && (
        <Button
          size="sm"
          variant="secondary"
          href={`/opportunities?stage=${stage.id}`}
        >
          Browse all {totals.deals} deals
        </Button>
      )}
      {deals.map((deal) => (
        <DealCard
          key={deal.id}
          deal={deal}
          stages={stages}
          currentStageId={stage.id}
          canMove={canMove}
          moving={movingId === deal.id}
          onMove={(stageId) => onMove(deal.id, stageId)}
          onOpen={() => onOpenDeal(deal.id)}
          onDragStart={(event) => {
            event.dataTransfer.setData("text/plain", String(deal.id));
            event.dataTransfer.effectAllowed = "move";
            onDragStart(deal.id);
          }}
          onDragEnd={onDragEnd}
        />
      ))}
    </BoardColumn>
  );
}
