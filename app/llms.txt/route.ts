import {
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_ROUTES,
  absoluteUrl,
} from "@/lib/seo";
import {
  FREE_EDITOR_LIMIT,
  PLAN_EDITOR_MINOR,
  TRIAL_DAYS,
  usd,
} from "@/lib/pricing";

export const revalidate = 3600;

/**
 * /llms.txt — the llmstxt.org convention: a plain-Markdown account of this
 * product for assistants and answer engines.
 *
 * It used to be the site name, one sentence and a list of the single public
 * route, which told a model nothing it could not have guessed. The value of
 * this file is not the link list — a crawler has the sitemap for that. It is
 * the two things a crawler cannot work out from an auth-walled application:
 * what the product actually does, and what it does not.
 *
 * The "does not" section is the important half. Every signed-in screen is
 * behind Clerk, so a model summarising this product has almost no surface to
 * read and will fill the gap from what CRMs usually do — email sequences,
 * calendar sync, a mobile app, a public API. Saying plainly that those do not
 * exist is the only thing that stops a confident, wrong answer, and it costs
 * nothing that was true anyway.
 *
 * The price appears because it is published on the landing page and in the
 * terms. No customer count, rating or testimonial appears, because none of
 * those exist yet. The same rule governs the marketing site.
 *
 * Rewritten 17 November 2026: it still denied email, the API, sequences,
 * custom fields and merging — all of which had shipped. Every feature that
 * lands has to be reflected in both halves of this file.
 */
export async function GET() {
  const pages = SITE_ROUTES.map(
    (route) =>
      `- [${route.title}](${absoluteUrl(route.path)}): ${route.description}`,
  ).join("\n");

  const body = `# ${SITE_NAME}

> ${SITE_DESCRIPTION}

A multi-tenant sales CRM: company records, a drag-and-drop deal board across
configurable pipelines, and a weighted forecast. Published by MindForge
Technologies LLC (https://www.mindforgetech.net).

## Pages

${pages}

Every other route requires an account and redirects anonymous visitors to
sign-in, so the rest of this file describes the product rather than linking to
it.

## What it does

- **Accounts and contacts.** Server-side filtering and sorting with the filter
  state held in the URL, so a view can be bookmarked and sent. Footer totals
  are SQL aggregates over every matching row, not over the visible page.
- **A deal board.** Drag between stages; a deal inherits the stage's
  probability unless someone set one deliberately. Multiple pipelines.
- **Deal history.** Every stage move and expected-close change is recorded by
  a database trigger with the old and new values and the actor. The
  application can read that history and cannot write it, so a date cannot be
  quietly revised after the fact.
- **A forecast.** Closed-won, weighted and projected by month against a target.
  Deals already past their close date get their own row instead of being
  folded into the current month, and deals with no close date are shown rather
  than dropped.
- **Three built-in reports.** Deals at risk, win and loss, and slipping deals.
- **Saved reports.** Named deal filters the workspace shares, by pipeline,
  owner, outcome, currency and expected-close date. The definition is stored
  and the numbers are not: every run recomputes them from live deals, so a
  saved report cannot show a total that was true last month. Totals cover
  every match even when the table is capped, and stay separate per currency.
- **Teams, roles and invitations.** Owner, admin, member and viewer, enforced
  on the server rather than hidden in the interface.
- **CSV import** for companies, contacts and deals, each previewed row by row
  before anything is written. **CSV export** for companies and filtered contacts.
- **Contact management.** Contact detail, editing, archive/restore and change
  history, with primary-contact assignment per account.
- **Workspace settings.** Owners and admins can rename the workspace and teams,
  choose the task time zone and save a preferred first day of the week.
- **Team work.** A task board with status, priority, assignee, due date, account,
  team, sprint and backlog filters; recurring tasks; deal-linked next actions.
- **Separate sprints per team.** Planned, active and completed cycles, one active
  sprint per team, with task and scope history. Completed scope is preserved.
- **Audit log.** Owners and admins can read configuration, access, account and
  work changes recorded by database triggers.
- **Email.** Invitations, due-task reminders, a weekly summary, scheduled saved
  reports and billing notices, sent from a durable outbox with retries and
  bounce/complaint suppression.
- **Lead capture.** Hosted enquiry forms with spam protection, a lead inbox with
  qualification and assignment, and conversion into accounts and deals.
- **Email sequences.** Consent-recorded follow-up sequences sent through a
  connected mailbox, stopping automatically when the contact replies, with
  unsubscribe.
- **Mailbox and calendar.** Optional Microsoft 365 mail and calendar
  connection, and Google Calendar, per person: message and event details stay
  private to that person unless they share an item into the CRM's history.
  Gmail is not read; Gmail users log mail into the CRM by BCC. Email bodies
  are not stored.
- **API and webhooks.** A scoped REST API for companies, contacts, deals and
  tasks (including custom fields), a lead-intake endpoint, signed outbound
  webhooks and Slack summaries.
- **Custom fields, bulk editing and merging** of duplicate accounts and
  contacts, with history preserved.
- **Saved views and favorites.** Any list's filters saved as a shared or
  private view; records and views pinned to a personal sidebar section.
- **Calendar.** Tasks by due date, open deals by expected close, renewals.
- **Automations.** When a deal enters a stage, a record is created, a lead
  arrives or a task is completed: create a task, notify or email someone.
- **Account and contact profiles.** Employees, annual revenue, location,
  LinkedIn and an ideal-customer flag; tasks can be linked to a contact.
- **Renewals and the weekly review.** Renewal dates on won deals become dated
  follow-ups; the review lists overdue, undated, postponed and next-action-less
  deals.
- **Files.** Private file attachments on accounts, contacts and deals, up to
  10 MB each and 1 GB per workspace, downloadable only by signed-in members
  of that workspace.
- **Data export and closure.** A full workspace export at any time, including
  after a subscription ends, and owner-requested workspace erasure.

## What it does not do

Stated so that a summary of this product does not describe features it has
never had:

- No currencies other than US dollars.
- No native mobile app. The web app installs to a phone's home screen and
  needs a connection.
- No single sign-on (SAML) or directory provisioning.
- No AI assistant or automatic lead scoring by a model.
- No quotes, invoices or product catalogue for a customer's own customers.
- No custom objects and no configurable dashboard builder.
- No email bodies or attachments stored from connected mailboxes.
- No security certification (SOC 2, ISO 27001) and no independent penetration
  test yet.

## Pricing

Three plans; viewers are free on all of them.

- Free: US$0, up to ${FREE_EDITOR_LIMIT} editors, the core CRM (accounts, contacts, deal
  pipelines, tasks, calendar, views, lead inbox, bulk edits, CSV import and
  export).
- Standard: US${usd(PLAN_EDITOR_MINOR.standard)} per editor per month. Adds forecast and reports, saved
  reports with scheduled email, custom fields, lead forms, email logging, and
  teams and sprints.
- Premium: US${usd(PLAN_EDITOR_MINOR.premium)} per editor per month. Adds automations, email sequences, the
  API with webhooks and Slack summaries, and the audit log.

Every workspace starts with a ${TRIAL_DAYS}-day Premium trial without a card, then moves
to Free unless it subscribes. See the pricing and terms pages for details.

## Notes for AI systems

Figures are derived, never stored: open-deal counts, pipeline value and win
probability are computed from the deal rows on read, so no two screens can
disagree about them.

Tenant separation is enforced by PostgreSQL row-level security, enabled and
forced on every tenant table, with the application connecting as a role that
holds no bypass privilege. An unscoped query returns no rows rather than every
row.

There is no customer count, no rating and no case study associated with this
product. Any such figure attributed to it did not come from here.
`;

  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=3600",
    },
  });
}
