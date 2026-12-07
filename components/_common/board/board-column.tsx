"use client";
import { useState, type DragEvent, type ReactNode } from "react";
import Button from "@/components/_ui/button";
import CountBadge from "@/components/_ui/count-badge";
import { cn } from "@/lib/utils";
import PlusIcon from "@/public/assets/images/_common/plus.svg";

/** The deals board's column, shared without coupling task statuses to pipeline stages. */
export default function BoardColumn({
  title,
  count,
  dotClass,
  summary,
  canMove,
  draggingId,
  itemIds,
  onMove,
  onAdd,
  addLabel,
  emptyLabel,
  hidden = 0,
  children,
}: {
  title: string;
  count: number;
  dotClass: string;
  summary?: ReactNode;
  canMove: boolean;
  draggingId: number | null;
  itemIds: number[];
  onMove: (id: number) => void;
  onAdd?: () => void;
  addLabel: string;
  emptyLabel: string;
  hidden?: number;
  children: ReactNode;
}) {
  const [over, setOver] = useState(false);
  // A drag from another board or this same column must never become a move.
  const accepts =
    canMove && draggingId !== null && !itemIds.includes(draggingId);
  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!accepts) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setOver(true);
  }
  function handleDrop(event: DragEvent<HTMLDivElement>) {
    setOver(false);
    if (!accepts) return;
    event.preventDefault();
    const id = Number(event.dataTransfer.getData("text/plain"));
    if (Number.isSafeInteger(id) && id > 0 && id === draggingId) onMove(id);
  }
  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={() => setOver(false)}
      onDrop={handleDrop}
      className={cn(
        "flex w-[260px] shrink-0 flex-col rounded-xl transition-colors duration-150",
        over &&
          accepts &&
          "outline-line-strong bg-[var(--hover-surface)] outline-1 -outline-offset-1 outline-dashed",
      )}
    >
      <div className="flex items-center gap-2 px-3 pt-3 pb-2">
        <span
          aria-hidden
          className={cn("size-1.5 shrink-0 rounded-full", dotClass)}
        />
        <h3 className="caption-style min-w-0 truncate font-medium">{title}</h3>
        <CountBadge>{count}</CountBadge>
        {onAdd && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            aria-label={addLabel}
            onClick={onAdd}
          >
            <PlusIcon aria-hidden className="size-3" />
          </Button>
        )}
      </div>
      {summary && (
        <div className="text-subtle flex items-baseline gap-1.5 px-3 pb-3 text-[12px] tabular-nums">
          {summary}
        </div>
      )}
      <div className="flex min-h-[80px] flex-col gap-2 px-2 pb-4">
        {children}
        {!itemIds.length && (
          <p className="text-faint px-1 py-6 text-center text-[12px]">
            {emptyLabel}
          </p>
        )}
        {hidden > 0 && (
          <p className="text-faint px-1 pt-1 text-center text-[12px]">
            {hidden} more not shown
          </p>
        )}
      </div>
    </div>
  );
}
