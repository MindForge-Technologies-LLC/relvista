import { PublicPage, Section } from "@/components/public/public-page";
import { pageMetadata, SITE_NAME } from "@/lib/seo";
import { AnnotatedText } from "@/components/componentry/annotated-text";

/*
 * The "how the numbers work" page GO-LIVE 2.5 asked for.
 *
 * The product's case rests on its figures agreeing with each other, and none
 * of that is visible from outside the sign-in page. Each rule below is the
 * behaviour of a named module — lib/db/forecast.ts for the buckets,
 * lib/db/companies.ts for value-weighted probability, lib/money.ts for exact
 * amounts, the 0052/0053 migrations and lib/db/slippage.ts for postponements
 * — so if one of them changes, this page has to change with it.
 */

export const metadata = pageMetadata({
  title: `How the numbers work — ${SITE_NAME}`,
  description:
    "Why the account totals, the deal board and the forecast always agree, and how overdue and undated deals are counted.",
  path: "/how-it-works",
});

export default function HowItWorksPage() {
  return (
    <PublicPage
      title="How the numbers work"
      intro={
        <>
          A pipeline figure is only useful if the next screen{" "}
          {/* Componentry "Annotated Text" (MIT), 30 Nov 2026. */}
          <AnnotatedText variant="underline" color="text-primary">agrees with it</AnnotatedText>. These are the
          rules every total in the product follows.
        </>
      }
    >
      <Section title="Every figure is worked out from the deals themselves">
        <p>
          Open deals per account, pipeline value, win probability and the
          forecast are not stored anywhere. They are calculated from the deals
          each time you look. So when a deal moves stage, the account, the
          board and the forecast all change together, because there is no
          second copy of the number to fall out of step.
        </p>
      </Section>

      <Section title="Overdue deals get their own row">
        <p>
          An open deal whose expected close date has passed is shown as
          overdue, separately — not folded into this month, where it would
          flatter the forecast, and not left in a past month that has scrolled
          out of view.
        </p>
      </Section>

      <Section title="Deals with no close date are counted, not dropped">
        <p>
          Open deals without a close date appear in their own &ldquo;No close
          date&rdquo; row. A forecast that quietly leaves them out improves
          every time someone forgets to fill in a field.
        </p>
      </Section>

      <Section title="Won and lost deals count in the month they closed">
        <p>
          Attainment is a question about what happened, so a closed deal is
          counted in the month it was actually won or lost, not the month it
          was expected to close.
        </p>
      </Section>

      <Section title="Win probability is weighted by value">
        <p>
          Each stage carries a probability. An account&apos;s win probability
          is the value-weighted average across its open deals, so a large deal
          at an early stage pulls the figure more than a small one at a late
          stage. A plain average would treat a $500 deal and a $50,000 deal as
          equally important.
        </p>
      </Section>

      <Section title="Money is exact">
        <p>
          Amounts are stored as whole cents, never as floating-point numbers,
          and imported values such as $100.25 stay $100.25 through every edit,
          total and export. Amounts are in US dollars.
        </p>
      </Section>

      <Section title="Slipping deals are visible">
        <p>
          Every change to a deal&apos;s stage and close date is recorded by the
          database and cannot be edited afterwards. So the weekly review can
          show which deals have been postponed and how many times, and the
          answer to &ldquo;who moved this date, and when&rdquo; is always
          there.
        </p>
      </Section>
    </PublicPage>
  );
}
