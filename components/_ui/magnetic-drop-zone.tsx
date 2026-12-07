"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { cn } from "@/lib/utils";

/**
 * A drop target that notices a file being dragged towards it and leans in
 * before the file lands, so it is obvious where to let go. After JP's
 * (dqnamo.com) "Magnetic Drop Zone"; written here from scratch, as his
 * kitchen code carries no licence.
 *
 * Only file drags count — dragging a table row or selected text past it does
 * nothing. Clicking it opens the file picker, so it is also the keyboard and
 * touch path.
 */
const REACH = 160;
const PULL = 8;
const SPRING = { stiffness: 280, damping: 24, mass: 0.65 };

function isFileDrag(e: DragEvent) {
  return !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
}

export default function MagneticDropZone({
  onFiles,
  disabled,
  multiple = true,
  className,
  children,
}: {
  onFiles: (files: FileList) => void;
  disabled?: boolean;
  multiple?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const zone = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const reduce = useReducedMotion();
  const [near, setNear] = useState(false);
  const [over, setOver] = useState(false);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const scale = useMotionValue(1);
  const sx = useSpring(x, SPRING);
  const sy = useSpring(y, SPRING);
  const ss = useSpring(scale, SPRING);

  useEffect(() => {
    if (disabled) return;
    function reset() {
      x.set(0);
      y.set(0);
      scale.set(1);
      setNear(false);
      setOver(false);
    }
    function move(e: DragEvent) {
      if (!isFileDrag(e) || !zone.current) return;
      const r = zone.current.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const inside =
        e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      // Distance to the edge rather than the centre, so a wide zone pulls as
      // soon as the file is near any part of it.
      const edge = Math.hypot(
        Math.max(r.left - e.clientX, 0, e.clientX - r.right),
        Math.max(r.top - e.clientY, 0, e.clientY - r.bottom),
      );
      const pull = inside ? 0 : Math.max(0, 1 - edge / REACH);
      setNear(pull > 0 || inside);
      setOver(inside);
      if (reduce) return;
      const len = Math.hypot(dx, dy) || 1;
      x.set((dx / len) * pull * PULL);
      y.set((dy / len) * pull * PULL);
      scale.set(inside ? 1.015 : 1 + pull * 0.01);
    }
    function leave(e: DragEvent) {
      // relatedTarget is null when the drag leaves the window.
      if (!e.relatedTarget) reset();
    }
    window.addEventListener("dragover", move);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", reset);
    window.addEventListener("dragend", reset);
    return () => {
      window.removeEventListener("dragover", move);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", reset);
      window.removeEventListener("dragend", reset);
    };
  }, [disabled, reduce, x, y, scale]);

  return (
    <motion.div
      ref={zone}
      style={{ x: sx, y: sy, scale: ss }}
      data-near={near || undefined}
      data-over={over || undefined}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && input.current?.click()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          input.current?.click();
        }
      }}
      onDragOver={(e) => {
        if (!disabled) e.preventDefault();
      }}
      onDrop={(e) => {
        if (disabled) return;
        e.preventDefault();
        if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
      }}
      className={cn(
        "border-border text-subtle flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-4 text-center text-[12px] transition-colors",
        "data-[near]:border-[var(--primary)] data-[near]:text-foreground data-[over]:bg-[var(--hover-surface)]",
        "focus-visible:ring-2 focus-visible:ring-[var(--ring-soft)] focus-visible:outline-none",
        disabled && "cursor-default opacity-60",
        className,
      )}
    >
      {children}
      <input
        ref={input}
        type="file"
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          if (e.target.files?.length) onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </motion.div>
  );
}
