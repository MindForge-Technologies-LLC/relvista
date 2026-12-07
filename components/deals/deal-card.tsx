"use client";
import type { DragEvent } from "react";
import BoardCardMeta from "@/components/_common/board/board-card-meta";
import SegmentBar from "@/components/_common/segment-bar";
import BoardCard from "@/components/_common/board/board-card";
import type { BoardDeal, BoardStage } from "@/lib/db/deals";
import { daysUntil, formatCloseDate, formatMinor } from "@/lib/deals";
type DealCardProps = {
  deal: BoardDeal;
  stages: BoardStage[];
  currentStageId: number;
  /** False while the move is in flight, or when the viewer may not move deals. */
  canMove: boolean;
  moving: boolean;
  onMove: (stageId: number) => void;
  onOpen: () => void;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
};

export default function DealCard({
  deal,
  stages,
  currentStageId,
  canMove,
  moving,
  onMove,
  onOpen,
  onDragStart,
  onDragEnd,
}: DealCardProps) {
  const overdue =
    deal.expectedClose !== null && daysUntil(deal.expectedClose) < 0;

  return (
    <BoardCard
      title={deal.name}
      subtitle={deal.companyName}
      destinations={stages}
      currentId={currentStageId}
      destinationLabel="stage"
      canMove={canMove}
      moving={moving}
      onMove={onMove}
      onOpen={onOpen}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      footer={
        <BoardCardMeta
          dateLabel={
            deal.expectedClose ? formatCloseDate(deal.expectedClose) : null
          }
          emptyLabel="No close date"
          overdue={overdue}
          person={deal.ownerName}
          avatar={deal.ownerAvatar}
        />
      }
    >
      <p className="mt-2.5 text-[15px] leading-none font-medium tabular-nums">
        {formatMinor(deal.valueMinor, deal.currency)}
      </p>

      <div className="mt-2 flex items-center gap-2">
        <SegmentBar percent={deal.probability} className="w-full" />
        <span className="text-subtle w-[4ch] shrink-0 text-right text-[12px] tabular-nums">
          {deal.probability}%
        </span>
      </div>
    </BoardCard>
  );
}
