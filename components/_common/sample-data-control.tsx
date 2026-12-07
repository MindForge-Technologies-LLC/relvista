"use client";

import { useState, useTransition } from "react";
import Button from "@/components/_ui/button";
import {
  loadSampleDataAction,
  removeSampleDataAction,
} from "@/app/actions/sample-data";

/**
 * The way into, and out of, the sample pipeline.
 *
 * Renders nothing unless it has something to offer: an empty workspace gets
 * the offer to load it, a workspace that contains it gets told so and given
 * the way to remove it, and everything in between — a real workspace with real
 * accounts — sees no trace of the feature at all.
 *
 * The "contains sample data" notice is not optional politeness. Fictional
 * deals sit in the same forecast as real ones, so for as long as they are
 * there every total on every screen is partly made up, and the person looking
 * at the forecast needs to be told that by the product rather than remember it.
 *
 * Removing takes two steps because it also archives anything added to the
 * sample accounts since — a real contact attached to a fictional company goes
 * with it — and the confirmation is where that gets said.
 */
export default function SampleDataControl({
  present,
  empty,
  canManage,
}: {
  present: boolean;
  empty: boolean;
  canManage: boolean;
}) {
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!present && !(empty && canManage)) return null;

  function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    start(async () => {
      try {
        const result = await action();
        if (!result.ok) setError(result.error ?? "That did not work.");
        setConfirming(false);
      } catch {
        setError("That did not work. Reload and try again.");
      }
    });
  }

  return (
    <div className="border-border bg-card flex flex-wrap items-center gap-3 rounded-xl border p-4">
      {present ? (
        confirming ? (
          <>
            <p className="text-subtle mr-auto max-w-xl text-[13px] leading-relaxed">
              Remove the five sample accounts? Their contacts, deals and tasks
              are archived with them — including anything you have added to a
              sample account since.
            </p>
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              Keep it
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={pending}
              onClick={() => run(removeSampleDataAction)}
            >
              {pending ? "Removing…" : "Remove sample data"}
            </Button>
          </>
        ) : (
          <>
            <p className="text-subtle mr-auto max-w-xl text-[13px] leading-relaxed">
              <span className="text-foreground font-medium">
                This workspace contains sample data.
              </span>{" "}
              Five fictional accounts and their deals are included in every
              total you see, so the figures are not yours yet.
            </p>
            {canManage && (
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() => setConfirming(true)}
              >
                Remove sample data…
              </Button>
            )}
          </>
        )
      ) : (
        <>
          <p className="text-subtle mr-auto max-w-xl text-[13px] leading-relaxed">
            <span className="text-foreground font-medium">
              See it with a pipeline in it.
            </span>{" "}
            Load five fictional accounts — a late deal, an undated one, one
            postponed twice, a renewal coming up — and remove them again
            whenever you like.
          </p>
          <Button
            size="sm"
            variant="primary"
            disabled={pending}
            onClick={() => run(loadSampleDataAction)}
          >
            {pending ? "Loading…" : "Load sample data"}
          </Button>
        </>
      )}
      {error && (
        <p role="alert" className="text-danger w-full text-[12px]">
          {error}
        </p>
      )}
    </div>
  );
}
