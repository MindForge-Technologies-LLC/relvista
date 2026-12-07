"use client";
import type { DragEvent, MouseEvent, ReactNode } from "react";
import Button from "@/components/_ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/_ui/dropdown-menu";
import { cn } from "@/lib/utils";
import DotsIcon from "@/public/assets/images/companies/table/dots-horizontal.svg";

/** Extracted from DealCard so task and deal cards share appearance and keyboard/touch moves. */
export default function BoardCard<Id extends string | number>({
  title,
  subtitle,
  destinations,
  currentId,
  destinationLabel,
  canMove,
  moving,
  onMove,
  onOpen,
  onDragStart,
  onDragEnd,
  children,
  footer,
}: {
  title: string;
  subtitle: ReactNode;
  destinations: { id: Id; name: string }[];
  currentId: Id;
  destinationLabel: string;
  canMove: boolean;
  moving: boolean;
  onMove: (id: Id) => void;
  onOpen: () => void;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  function stop(event: MouseEvent) {
    event.stopPropagation();
  }
  return (
    <article
      /*
       * Dragging is the fast path, not the only one. The menu beside the
       * title moves the same record with the keyboard and on touch, where a
       * drag either does not fire or fights the column's own scrolling.
       */
      draggable={canMove && !moving}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      aria-busy={moving || undefined}
      /*
       * Clicking anywhere on the card opens the record, and a drag does not
       * end in a click, so the two gestures do not fight. The card itself
       * is not focusable: it already contains a button, and a focusable
       * container wrapping a control is a thing screen readers announce
       * twice and keyboards tab through for no gain. The title below is the
       * real control, and the menu stops propagation so choosing a stage
       * does not also open the panel.
       */
      onClick={onOpen}
      className={cn(
        "bg-card border-border group/card cursor-pointer rounded-xl border p-3 transition-opacity duration-150",
        canMove && "active:cursor-grabbing",
        moving && "opacity-50",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-[13px] leading-tight font-medium">
            {/* eslint-disable-next-line no-restricted-syntax -- The card title is the focus target inside the shared board card, not a standalone action button. */}
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onOpen();
              }}
              className="focus-visible:outline-ring block w-full truncate text-left outline-none focus-visible:outline-1 focus-visible:outline-offset-2"
            >
              {title}
            </button>
          </h4>
          <p className="text-subtle mt-0.5 truncate text-[12px] leading-tight">
            {subtitle}
          </p>
        </div>

        {canMove && !moving && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild onClick={stop}>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Move ${title} to another ${destinationLabel}`}
              >
                <DotsIcon aria-hidden className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={stop}>
              <DropdownMenuLabel>Move to</DropdownMenuLabel>
              {destinations
                .filter((destination) => destination.id !== currentId)
                .map((destination) => (
                  <DropdownMenuItem
                    key={destination.id}
                    onSelect={() => onMove(destination.id)}
                  >
                    {destination.name}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {children}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        {footer}
      </div>
    </article>
  );
}
