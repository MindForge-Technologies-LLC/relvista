"use client";

import { useState, useTransition } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, Check, ChevronDown, X } from "@/components/onboarding/icons";
import Button from "@/components/_ui/button";
import { CHECKLIST, type ChecklistProgress } from "@/lib/onboarding";
import { dismissChecklistAction } from "@/app/actions/onboarding";
import { cn } from "@/lib/utils";

/**
 * The getting-started checklist, bottom-right of every signed-in screen
 * until it is finished or dismissed.
 *
 * `progress` is computed on the server from the rows in this workspace
 * (`lib/db/onboarding.ts`), so items tick themselves off as the person
 * works — nothing here records completion. Collapsed it is a small pill
 * with a progress ring, so it never covers a table; expanded it lists the
 * five steps with a link to the screen where each one happens.
 */
export default function GettingStarted({
  progress,
}: {
  progress: ChecklistProgress;
}) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [pending, start] = useTransition();
  const done = CHECKLIST.filter((c) => progress[c.key]).length;
  const total = CHECKLIST.length;
  const nextItem = CHECKLIST.find((c) => !progress[c.key]);

  if (hidden || done === total) return null;

  const radius = 9;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-40 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="border-border bg-card pointer-events-auto w-[340px] max-w-full rounded-2xl border p-4 shadow-[0_24px_48px_-24px_rgba(0,0,0,0.45)]"
            role="dialog"
            aria-label="Getting started"
          >
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-medium">Get started with Relvista</p>
                <p className="text-subtle mt-0.5 text-[12px]">
                  {done} of {total} done · ticks off as you work
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Collapse"
                onClick={() => setOpen(false)}
              >
                <ChevronDown className="size-4" aria-hidden />
              </Button>
            </div>

            <div className="bg-muted mt-3 h-1.5 overflow-hidden rounded-full">
              <motion.div
                className="bg-primary h-full rounded-full"
                initial={false}
                animate={{ width: `${(done / total) * 100}%` }}
                transition={{ duration: reduce ? 0 : 0.6, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>

            <ol className="mt-3 grid gap-1">
              {CHECKLIST.map((item) => {
                const complete = progress[item.key];
                const isNext = item.key === nextItem?.key;
                return (
                  <li key={item.key}>
                    <Button
                      href={item.href}
                      variant="item"
                      size="none"
                      onClick={() => setOpen(false)}
                      className={cn("rounded-xl p-2.5", isNext && "bg-muted")}
                    >
                      <span
                        className={cn(
                          "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
                          complete
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border",
                        )}
                        aria-hidden
                      >
                        {complete && <Check className="size-3" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "block text-[13px] font-medium",
                            complete && "text-subtle line-through decoration-1",
                          )}
                        >
                          {item.title}
                          <span className="sr-only">{complete ? " (done)" : ""}</span>
                        </span>
                        {!complete && (
                          <span className="text-subtle mt-0.5 block text-[12px] leading-snug">
                            {item.detail}
                          </span>
                        )}
                      </span>
                      {isNext && <ArrowRight className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />}
                    </Button>
                  </li>
                );
              })}
            </ol>

            <div className="border-border mt-3 flex items-center border-t pt-3">
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const result = await dismissChecklistAction();
                    if (result.ok) setHidden(true);
                  })
                }
              >
                <X className="size-3.5" aria-hidden />
                Hide checklist
              </Button>
              <span className="text-subtle ml-auto text-[11px]">Bring it back from Help</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Button
        variant="primary"
        size="md"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="pointer-events-auto h-10 gap-2 pr-4 pl-2.5"
      >
        <svg viewBox="0 0 24 24" className="size-6 -rotate-90" aria-hidden>
          <circle cx="12" cy="12" r={radius} fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2.5" />
          <motion.circle
            cx="12"
            cy="12"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={false}
            animate={{ strokeDashoffset: circumference * (1 - done / total) }}
            transition={{ duration: reduce ? 0 : 0.8, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
        {open ? "Getting started" : nextItem ? `Next: ${nextItem.title}` : "Getting started"}
        <span className="tabular-nums opacity-70">
          {done}/{total}
        </span>
      </Button>
    </div>
  );
}
