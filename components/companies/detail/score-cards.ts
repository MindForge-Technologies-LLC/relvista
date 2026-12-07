import type { ScoreKind } from "@/lib/db/scores";

/**
 * What the three cards are asking.
 *
 * Copy, not data — which is why it is here rather than coming out of a
 * table. The kinds are a closed set the column checks, so a card added here
 * without a migration fails the insert rather than quietly scoring nothing.
 *
 * `SCORE_CARDS` in `data/companies.ts` held this and a great deal more: a
 * reviewer, an avatar, a verdict, a rating and an "Updated 2h ago" that was
 * the same on every account in every workspace. All five of those are rows
 * now; these three lines are the part that was never data.
 */
export const SCORE_CARDS: {
  kind: ScoreKind;
  title: string;
  description: string;
}[] = [
  {
    kind: "business",
    title: "Business fit",
    description:
      "How well the company matches the customers this product is built for.",
  },
  {
    kind: "technical",
    title: "Technical fit",
    description:
      "Integration readiness, security requirements, and whether their stack is one this works in.",
  },
  {
    kind: "commercial",
    title: "Commercial fit",
    description:
      "Budget, timing, and whether the people in the room can sign.",
  },
];
