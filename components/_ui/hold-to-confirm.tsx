"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * A destructive action that has to be held, then gives a few seconds to
 * undo before anything happens. After JP's (dqnamo.com) "Hold to Confirm";
 * written here from scratch, as his kitchen code carries no licence.
 *
 * Why hold rather than a confirm() box: the dialog trains people to press
 * OK without reading, and it cannot be undone. Holding is deliberate, and
 * the undo window covers the slip that gets through anyway — `onConfirm`
 * runs only when the window closes.
 *
 * Keyboard: hold Space or Enter. Releasing early cancels.
 */
export default function HoldToConfirm({
  label,
  onConfirm,
  holdMs = 900,
  undoMs = 4000,
  disabled,
  className,
  children,
}: {
  /** Accessible name, e.g. "Hold to remove contract.pdf". */
  label: string;
  onConfirm: () => void;
  holdMs?: number;
  undoMs?: number;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [holding, setHolding] = useState(false);
  const [pending, setPending] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmRef = useRef(onConfirm);
  useEffect(() => {
    confirmRef.current = onConfirm;
  }, [onConfirm]);
  useEffect(
    () => () => {
      if (holdTimer.current) clearTimeout(holdTimer.current);
      // Leaving the page inside the undo window still carries out the action
      // the person confirmed.
      if (undoTimer.current) {
        clearTimeout(undoTimer.current);
        confirmRef.current();
      }
    },
    [],
  );

  function start() {
    if (disabled || pending || holdTimer.current) return;
    setHolding(true);
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      setHolding(false);
      setPending(true);
      undoTimer.current = setTimeout(() => {
        undoTimer.current = null;
        setPending(false);
        confirmRef.current();
      }, undoMs);
    }, holdMs);
  }
  function cancel() {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    setHolding(false);
  }
  function undo() {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = null;
    setPending(false);
  }

  if (pending)
    return (
      <span className="inline-flex items-center gap-2 text-[12px]" role="status">
        <span className="text-subtle">Removing…</span>
        <button
          type="button"
          onClick={undo}
          className="text-foreground rounded px-1.5 py-0.5 font-medium underline underline-offset-4"
        >
          Undo
        </button>
      </span>
    );

  return (
    <button
      type="button"
      aria-label={label}
      title="Hold to confirm"
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") cancel();
      }}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        "text-subtle hover:text-foreground relative inline-flex size-8 items-center justify-center overflow-hidden rounded-md select-none hover:bg-[var(--hover-surface)] focus-visible:ring-2 focus-visible:ring-[var(--ring-soft)] focus-visible:outline-none disabled:opacity-50",
        className,
      )}
    >
      <span
        aria-hidden
        className="bg-destructive/20 absolute inset-y-0 left-0 ease-linear"
        style={{
          width: holding ? "100%" : "0%",
          transitionProperty: "width",
          transitionDuration: holding ? `${holdMs}ms` : "150ms",
        }}
      />
      <span className="relative">{children}</span>
    </button>
  );
}
