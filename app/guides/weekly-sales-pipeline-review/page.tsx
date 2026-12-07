import Link from "next/link";
import { PublicPage, Section } from "@/components/public/public-page";
import { FREE_EDITOR_LIMIT } from "@/lib/pricing";
import { pageMetadata, SITE_NAME } from "@/lib/seo";

/*
 * Guide G3 from the Relvista SEO page plan (29 Nov 2026), written 30 Nov.
 *
 * The agenda is advice and is labelled as such; the timings are suggestions,
 * not measurements. Product statements describe the Review screen
 * (app/(app)/review, not plan-gated), recurring tasks and recorded stage and
 * close-date history, all on the Free plan. The forecast is Standard and is
 * labelled so where it appears.
 */

export const metadata = pageMetadata({
  title: `A weekly sales pipeline review agenda — ${SITE_NAME}`,
  description:
    "A 30-minute weekly pipeline review for small sales teams: overdue close dates, undated and postponed deals, missing next actions, and who does what by when.",
  path: "/guides/weekly-sales-pipeline-review",
});

export default function WeeklyPipelineReviewGuide() {
  return (
    <PublicPage
      title="A weekly pipeline review agenda for small sales teams"
      intro="A pipeline review is not a status meeting. Its job is to find the deals the forecast is quietly wrong about, and leave each one with an owner and a date. This agenda does that in about half an hour."
      updated="30 November 2026"
    >
      <Section title="Before the meeting">
        <p>
          Everyone updates their own deals first: stage, value, expected close
          date and the next action. A review spent typing in updates is a
          review that never gets to the decisions. Pick a fixed day and time,
          and make the reminder a recurring task rather than a calendar habit
          somebody has to remember.
        </p>
      </Section>

      <Section title="The agenda">
        <p>Suggested timings for a team of two to six people:</p>
        <ul>
          <li>
            <strong>Overdue close dates (10 minutes).</strong> Every open deal
            whose expected close date has passed. Each one gets a new, honest
            date or is closed as lost. An overdue deal left alone quietly
            inflates this month&apos;s forecast.
          </li>
          <li>
            <strong>Deals with no close date (5 minutes).</strong> A deal
            without a date cannot be forecast. Give it one or ask whether it is
            a deal at all.
          </li>
          <li>
            <strong>Postponed deals (5 minutes).</strong> Deals whose close date
            has moved out. One postponement is normal; the second one is a
            signal worth naming.
          </li>
          <li>
            <strong>No next action, or a late one (5 minutes).</strong> A deal
            with nothing scheduled is a deal nobody is working.
          </li>
          <li>
            <strong>Owners and dates (5 minutes).</strong> Read back every
            action agreed, who owns it and when it is due.
          </li>
        </ul>
        <p>
          Leave wins, demos and new leads for another meeting. They are good
          news, and good news fills any time it is given.
        </p>
      </Section>

      <Section title="Why the history matters">
        <p>
          A deal that has been &ldquo;closing next month&rdquo; for three months
          looks fine on any single day. You only see the pattern if the old
          close dates are kept. Record each change of stage and close date,
          with who made it, rather than overwriting the field.
        </p>
      </Section>

      <Section title={`Running it in ${SITE_NAME}`}>
        <p>
          The Review screen lists exactly the groups above: open deals past
          their close date, deals with no close date, postponed deals, and
          deals with no next action or an overdue one, alongside the actions
          completed and stage moves made in the last seven days. Every stage
          move and close-date change is recorded by the database with the old
          value, the new one and who made it, and the application cannot
          rewrite that history.
        </p>
        <p>
          Recurring tasks repeat weekly, every two weeks or monthly, which
          covers the reminder. All of this is on the Free plan. The forecast
          against a target, and the slipping-deals and at-risk reports, are on
          Standard.
        </p>
      </Section>

      <Section title="A short checklist">
        <ul>
          <li>Deals updated by their owners before the meeting</li>
          <li>Every overdue deal re-dated or closed</li>
          <li>Every open deal has a close date</li>
          <li>Second postponements discussed, not just recorded</li>
          <li>Every open deal has a next action with a date</li>
          <li>Actions read back with owners and due dates</li>
        </ul>
        <p>
          {SITE_NAME} is free for up to {FREE_EDITOR_LIMIT} editors. See{" "}
          <Link href="/pricing">pricing</Link>,{" "}
          <Link href="/how-it-works">how the numbers work</Link>, or start
          earlier with{" "}
          <Link href="/guides/spreadsheet-to-crm">
            moving your spreadsheet into a CRM
          </Link>
          .
        </p>
      </Section>
    </PublicPage>
  );
}
