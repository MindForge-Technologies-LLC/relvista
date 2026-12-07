"use client";

import Avatar from "@/components/_ui/avatar";
import { Input } from "@/components/_ui/input";
import type { CompanyScore } from "@/lib/db/scores";
import { ago } from "@/lib/time";
import { cn } from "@/lib/utils";
import ClockIcon from "@/public/assets/images/companies/detail/clock.svg";
import StarFilledIcon from "@/public/assets/images/companies/detail/star-filled.svg";
import StarEmptyIcon from "@/public/assets/images/companies/detail/star-empty.svg";

/**
 * One assessment of an account, as somebody actually made it.
 *
 * The stars were a number on a fixture row; they are buttons now, because a
 * score card you cannot score is a picture of a score card. Clicking one
 * sets the rating locally and the panel's Save writes all three together —
 * a star that posted on every click would append a row for each of the four
 * you pass through on the way to five.
 *
 * The reviewer and the time are the ones attached to the saved judgement,
 * not to the person looking at it: every card used to read "Updated 2h ago"
 * for as long as the application was running.
 */

export type ScoreCardProps = {
  title: string;
  description: string;
  /** 0 when nobody has scored this yet, which is not a rating of zero. */
  stars: number;
  verdict: string;
  reviewerName: string | null;
  reviewerAvatar: string | null;
  scoredAt: Date | null;
  /** Superseded scores for this kind, newest first. Often empty. */
  earlier: CompanyScore[];
  readOnly: boolean;
  onStars: (stars: number) => void;
  onVerdict: (verdict: string) => void;
};

const STARS = [1, 2, 3, 4, 5];

export default function ScoreCard({
  title,
  description,
  stars,
  verdict,
  reviewerName,
  reviewerAvatar,
  scoredAt,
  earlier,
  readOnly,
  onStars,
  onVerdict,
}: ScoreCardProps) {
  return (
    <article className="bg-card ease-power3-out flex flex-col gap-4 rounded-lg p-4 shadow-[0px_4px_4px_0px_var(--drop),0px_0px_0px_1px_var(--ring-contrast),inset_0px_1px_0px_0px_var(--bevel-edge),inset_0px_0px_0px_1px_var(--bevel-edge)] transition-colors duration-150 hover:bg-[var(--hover-surface)]">
      <div className="flex flex-col gap-2">
        <h3>{title}</h3>
        <p className="text-soft">{description}</p>
      </div>

      <div className="caption-style flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {scoredAt ? (
            <>
              <span className="flex items-center gap-1">
                <Avatar
                  src={reviewerAvatar}
                  alt=""
                  name={reviewerName}
                  className="size-3"
                />
                {reviewerName ?? "Someone who has left"}
              </span>
              <span className="text-soft flex items-center gap-1">
                <ClockIcon aria-hidden className="size-3" />
                {ago(scoredAt)}
              </span>
            </>
          ) : (
            <span className="text-subtle">Not scored yet</span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {readOnly ? (
            <span className="text-soft">{verdict}</span>
          ) : (
            <Input
              value={verdict}
              onChange={(event) => onVerdict(event.target.value)}
              placeholder="Add a verdict"
              maxLength={120}
              aria-label={`Verdict for ${title.toLowerCase()}`}
              className="h-6 w-[150px] px-2 text-[12px]"
            />
          )}

          <span
            role="group"
            aria-label={`${title}: ${stars === 0 ? "not scored" : `${stars} out of 5`}`}
            className="text-line-strong flex items-center gap-px border-border bg-muted rounded-full border px-[3px] py-[2px]"
          >
            {STARS.map((value) => {
              const Icon = value <= stars ? StarFilledIcon : StarEmptyIcon;
              if (readOnly)
                return <Icon key={value} aria-hidden className="size-2.5" />;

              return (
                // eslint-disable-next-line no-restricted-syntax -- Each score dot belongs to the existing accessible rating control.
                <button
                  key={value}
                  type="button"
                  /*
                   * Sets the rating; there is no click that clears it. The
                   * table has no zero and cannot delete, so an un-score is
                   * not something this could carry out — and a control that
                   * appears to work and does not is the thing this panel is
                   * being rid of. Zero means nobody has scored it yet.
                   */
                  onClick={() => onStars(value)}
                  aria-label={`Rate ${title.toLowerCase()} ${value} out of 5`}
                  aria-pressed={value <= stars}
                  className={cn(
                    "ease-power3-out cursor-pointer rounded-[2px] transition-opacity duration-150",
                    "hover:opacity-70 focus-visible:outline-1 focus-visible:outline-offset-1",
                  )}
                >
                  <Icon aria-hidden className="size-2.5" />
                </button>
              );
            })}
          </span>
        </div>
      </div>

      {/*
        The reason this table is insert-only, finally on screen.

        A score that changed is the interesting part — "technical fit went
        from four to two in March" is what a deal review wants — and the
        panel used to show the newest row per kind and throw the rest away.
        A native <details> because it is closed by default, needs no state,
        and is keyboard- and screen-reader-operable without any help.
      */}
      {earlier.length > 0 && (
        <details className="group/history border-border border-t pt-3">
          <summary className="caption-style text-subtle hover:text-foreground focus-visible:outline-ring cursor-pointer list-none outline-none focus-visible:outline-1 focus-visible:outline-offset-2">
            {earlier.length} earlier {earlier.length === 1 ? "score" : "scores"}
          </summary>

          <ul className="mt-3 flex flex-col gap-2">
            {earlier.map((previous) => (
              <li
                key={`${previous.kind}-${previous.scoredAt.toISOString()}`}
                className="caption-style text-subtle flex items-baseline gap-2"
              >
                <span className="text-foreground shrink-0 tabular-nums">
                  {previous.stars}/5
                </span>
                {previous.verdict && (
                  <span className="min-w-0 truncate">{previous.verdict}</span>
                )}
                <span className="text-faint ml-auto shrink-0 whitespace-nowrap">
                  {/*
                    A reviewer who has left keeps their judgement: reviewer_id
                    is nullable so the score outlives the employment.
                  */}
                  {previous.reviewerName ?? "Someone who has left"} ·{" "}
                  {ago(previous.scoredAt)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
