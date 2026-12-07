import Link from "next/link";
import PriceCalculator from "@/components/pricing/price-calculator";
import ComparisonTable from "@/components/pricing/comparison-table";
import FeatureTable from "@/components/pricing/feature-table";
import PlanCards from "@/components/pricing/plan-cards";
import { PublicPage, Section } from "@/components/public/public-page";
import { AnnotatedText } from "@/components/componentry/annotated-text";
import { pageMetadata, SITE_NAME } from "@/lib/seo";
import { TRIAL_DAYS } from "@/lib/db/billing";
import { FREE_EDITOR_LIMIT, PLAN_EDITOR_MINOR } from "@/lib/pricing";
import { supportHref, supportLabel } from "@/lib/company";

/*
 * The pricing page: Free, Standard and Premium.
 *
 * Every answer below describes what the billing code does — lib/db/billing.ts,
 * app/actions/billing.ts, lib/stripe-seats.ts — and every figure and plan mark
 * comes from lib/pricing.ts, the table the server enforces.
 *
 * No "most popular" badge, no struck-through launch price, no customer
 * count: none of those exist.
 */

const STANDARD = `$${PLAN_EDITOR_MINOR.standard / 100}`;
const PREMIUM = `$${PLAN_EDITOR_MINOR.premium / 100}`;

export const metadata = pageMetadata({
  title: `Pricing — ${SITE_NAME}`,
  description: `Free for up to ${FREE_EDITOR_LIMIT} editors. Standard is ${STANDARD} and Premium ${PREMIUM} per editor per month; viewers are free on every plan, with a ${TRIAL_DAYS}-day free trial of Premium.`,
  path: "/pricing",
});

const QUESTIONS: [string, string][] = [
  [
    "Who counts as an editor?",
    `Anyone who can change records: owners, admins and members. Viewers can read everything and are free on every plan. Free allows up to ${FREE_EDITOR_LIMIT} editors; Standard and Premium have no limit.`,
  ],
  [
    "Is Free really free?",
    `Yes, with no time limit and no card. It includes the whole core CRM for up to ${FREE_EDITOR_LIMIT} editors. Reports, forms, email logging, automations, sequences and the API are on the paid plans.`,
  ],
  [
    "How does the trial work?",
    `Every new workspace starts with ${TRIAL_DAYS} days of Premium. Subscribe on any day and billing starts when the trial would have ended. If you do not subscribe, the workspace moves to Free: nothing is deleted.`,
  ],
  [
    `What if we have more than ${FREE_EDITOR_LIMIT} editors when the trial ends?`,
    "The workspace becomes read-only until it fits Free — make extra editors viewers in Settings — or an owner subscribes. Everyone can still read and export everything meanwhile.",
  ],
  [
    "What happens when we add or remove someone?",
    "The editor count on your subscription follows the workspace automatically. Stripe prorates the change, so you pay for the part of the month the editor was there, shown on your next invoice.",
  ],
  [
    "Can we switch between Standard and Premium?",
    "Yes, at any time from the billing page. The change is prorated. Moving to a lower plan keeps all your data; features the plan does not include stop until you move back.",
  ],
  [
    "What if a payment fails?",
    "The workspace stays fully usable on its plan while the payment is retried, and owners get an email. If it keeps failing, the subscription ends and the workspace moves to Free.",
  ],
  [
    "Can we cancel?",
    "Yes, at any time from the billing page. You keep your plan until the end of the month you have paid for, then move to Free. We do not refund part-months.",
  ],
  [
    "Do you charge tax?",
    "Tax is calculated at checkout from your billing address. Businesses can enter a VAT or tax ID there.",
  ],
  ["Is there an annual plan or a discount?", "Not yet. Billing is monthly only."],
];

export default function PricingPage() {
  return (
    <PublicPage
      wide
      title="Pricing"
      intro={
        <>
          Free for up to {FREE_EDITOR_LIMIT} editors,{" "}
          {/* Componentry "Annotated Text" (MIT), 30 Nov 2026, drawn once. */}
          <AnnotatedText variant="underline" color="text-primary">for good</AnnotatedText>. Standard is {STANDARD} and
          Premium {PREMIUM} per editor a month, and viewers are free on every plan. Try Premium free for{" "}
          {TRIAL_DAYS} days, no card needed.
        </>
      }
    >
      <PlanCards ctaHref="/sign-up" />

      <Section title="Compare the plans">
        <FeatureTable />
      </Section>

      <Section title="What would your team pay?">
        <div className="grid items-start gap-8 md:grid-cols-[minmax(0,420px)_1fr]">
          <PriceCalculator />
          <div className="text-subtle max-w-md text-[14px] leading-relaxed md:pt-2">
            <p>
              Paid plans are charged per editor. Viewers — anyone who only needs to read the pipeline — are
              free on every plan, so a team pays for the people who change records and nobody else.
            </p>
            <p className="mt-3">
              <Link href="/how-it-works" className="hover:text-foreground underline underline-offset-4">
                How the numbers work
              </Link>
            </p>
          </div>
        </div>
      </Section>

      <Section title="How it compares">
        <p>
          What a team pays each month on Relvista Standard, with everyone able to edit, against the CRMs
          people compare us with. Anyone who only needs to read the pipeline is free on Relvista.
        </p>
        <ComparisonTable />
      </Section>

      <Section title="Questions about billing">
        {/* Two columns of questions that open in place, so the page does not
            end in a wall of text. Native <details>: works without script. */}
        <div className="grid gap-x-10 md:grid-cols-2">
          {QUESTIONS.map(([q, a]) => (
            <details key={q} className="group border-border border-b py-4">
              <summary className="text-foreground flex cursor-pointer list-none items-center justify-between gap-4 font-medium [&::-webkit-details-marker]:hidden">
                {q}
                <span aria-hidden className="text-subtle transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2">{a}</p>
            </details>
          ))}
        </div>
      </Section>

      <Section title="What is not included yet">
        <ul>
          <li>Currencies other than US dollars</li>
          <li>Single sign-on (SAML)</li>
          <li>Annual billing</li>
        </ul>
        <p>
          Need one of these, or have a question first? Write to{" "}
          <a href={supportHref()}>{supportLabel()}</a>. The full terms are in
          the <Link href="/terms">terms of service</Link>.
        </p>
      </Section>
    </PublicPage>
  );
}
