import PageHeader from "@/components/_common/page-header";
/**
 * Help, which used to be a `NotBuilt` placeholder.
 *
 * It is linked twice — from the sidebar footer and from "Need help? Ask
 * us." in the company detail panel — so it was the last dead end a signed-in
 * person could reach from inside the product. A page that says "nothing has
 * been written" is honest and is still a dead end.
 *
 * What is here is deliberately not a documentation site. It is an
 * orientation: what each screen is for, what the figures mean, and what is
 * not built yet — written from the code rather than from a roadmap.
 *
 * Writing it from the code stopped it promising something that did not exist.
 * It did not stop the opposite, which is what actually happened: this page sat
 * unchanged while the product grew around it, until it was denying that saved
 * reports, teams, sequences and billing existed and telling people the
 * workspace was free. Rewritten 13 November 2026. The lists below are product
 * copy about a moving product, so changing a feature means re-reading them.
 */
import Link from "next/link";
import { providerName, supportHref, supportEmail } from "@/lib/company";
import ReplayOnboarding from "@/components/onboarding/replay-onboarding";
import { requireContext } from "@/lib/auth/context";

/*
 * Where support actually goes: `lib/company.ts`. The support inbox when
 * NEXT_PUBLIC_SUPPORT_EMAIL is set, the company website until then — never
 * an invented support@ address that would bounce.
 */

const SCREENS: { name: string; what: string }[] = [
  {
    name: "Companies",
    what:
      "Every account, with its open deals, pipeline value and weighted win " +
      "probability worked out from the deals themselves. Filters live in the " +
      "address bar, so a filtered view can be bookmarked and sent. The totals " +
      "under the table cover every account the filters match, not just the " +
      "ones on screen — when those differ the first cell says so.",
  },
  {
    name: "Deals Board",
    what:
      "The pipeline as columns. Dragging a deal between stages moves it and " +
      "updates the probability the stage carries, and the forecast changes " +
      "with it, because both read the same rows. A won deal can carry a " +
      "renewal date: thirty days before it, the deal's owner gets a dated " +
      "follow-up task rather than a date nobody is looking at.",
  },
  {
    name: "Saved views and favorites",
    what:
      "Any list's filters, sort and search can be saved as a view — shared " +
      "with the workspace or kept to yourself — from the View menu above the " +
      "list. Star an account, contact, deal, task or view to pin it to the " +
      "Favorites section of your sidebar. On Companies, Columns chooses which " +
      "columns show, and a saved view remembers that too.",
  },
  {
    name: "Calendar",
    what:
      "Tasks by due date, open deals by expected close and won deals by " +
      "renewal date, on one month. Overdue items are red. Switch to Mine to " +
      "see only your own.",
  },
  {
    name: "Automations",
    what:
      "Settings → Automations. When a deal enters a stage, a deal or account " +
      "is created, a lead arrives or a task is completed, create a task, send " +
      "a notification or send an email — to the record's owner, whoever made " +
      "the change, or a named person. Rules run within 15 minutes and act at " +
      "most once per change.",
  },
  {
    name: "Forecast",
    what:
      "Closed won, projected and attainment by month. Overdue deals get their " +
      "own row rather than being folded into the current month, and deals with " +
      "no close date are shown rather than dropped.",
  },
  {
    name: "Activities",
    what:
      "Calls, notes and stage changes, newest first. The log is append-only: " +
      "entries cannot be edited or deleted, so the history stays answerable.",
  },
  {
    name: "Contacts",
    what: "People, attached to the accounts they work for.",
  },
  {
    name: "Leads",
    what:
      "Enquiries before they are worth a deal, with their source, how far " +
      "they have been qualified and who owns them. Converting one creates the " +
      "account, contact and deal together, in a single transaction, so a " +
      "half-converted lead is not a state that can exist. Hosted enquiry " +
      "forms in Settings feed the same inbox.",
  },
  {
    name: "Tasks and sprints",
    what:
      "The next step on a deal, with an owner and a due date, on a board that " +
      "filters by team, assignee and overdue state. Reminders are sent on the " +
      "due date whether or not anyone opens the board. A task can repeat " +
      "weekly, fortnightly or monthly: finishing it creates the next one, " +
      "dated from when it was due. Each team runs its own sprint, one at a " +
      "time, and a completed sprint is frozen.",
  },
  {
    name: "Weekly review",
    what:
      "One screen for the meeting. It opens with how many open deals are " +
      "past their close date, undated, postponed or without a next action, " +
      "and how many next actions actually got done last week; then every " +
      "open deal with who owns the next step, renewals coming up, and what " +
      "each team committed to. A deal can sit under more than one heading. " +
      "All of it is worked out from the same deals and tasks as everywhere " +
      "else — nothing here is a separate copy of the numbers.",
  },
  {
    name: "Reports",
    what:
      "Win and loss by month and owner, deals at risk, slipping close dates, " +
      "and lead source and stage duration. A saved report stores its filters " +
      "rather than its results, so its totals are recomputed every time it is " +
      "opened. Saved reports can be mailed out daily or weekly, and exported " +
      "as CSV with exact values.",
  },
  {
    name: "Settings",
    what:
      "Members, roles and invitations, with every role checked on the server " +
      "rather than hidden in the interface: a viewer cannot change anything " +
      "anywhere. Also pipelines and stages, custom fields, bulk edits, " +
      "hosted lead forms, API keys and webhooks, mailbox and calendar " +
      "connections, notification preferences, the audit log, data export and " +
      "workspace closure.",
  },
  {
    name: "Billing",
    what:
      "A workspace is charged monthly: one base price including three " +
      "editors, then a price per additional editor. Viewers are free. New " +
      "workspaces have a trial that starts when the workspace is created. " +
      "When billing lapses the workspace becomes read-only — the data stays " +
      "readable and exportable rather than being held hostage.",
  },
];

/*
 * What this list is for.
 *
 * Every row is something a sales team might reasonably expect and will not
 * find, so that nobody spends an afternoon looking for a setting that was
 * never written. It is not a roadmap, and the absence of a row is not a
 * promise. Read it against the code before editing it: the previous version
 * of this list went stale in the worst possible direction, telling people
 * that saved reports, teams, sequences and billing did not exist months after
 * they shipped, and that the workspace was free when a trial was running.
 */
const NOT_YET = [
  "Currencies other than US dollars",
  "Quotes, invoices or a product catalogue for your own customers",
  "File attachments on records",
  "Custom objects and configurable dashboards",
  "Single sign-on and directory provisioning",
  "Native iPhone and Android apps — the web app installs to a phone's home screen instead, and needs a connection",
  "A guided tour; an empty workspace is offered sample data and a setup checklist instead",
];

export default async function HelpPage() {
  // Replaying onboarding is for the workspace owner, the only person who gets it.
  const isOwner = (await requireContext())?.org.role === "owner";
  return (
    <section className="min-h-0 flex-1 overflow-auto px-6 py-10">
      <div className="mx-auto flex max-w-2xl flex-col gap-10">
        <PageHeader
          title="Help"
          description="What each screen is for, and what is not built yet."
        />

        {isOwner && <ReplayOnboarding />}

        <div className="flex flex-col gap-6">
          {SCREENS.map((screen) => (
            <div key={screen.name}>
              <h3 className="text-[14px] font-medium">{screen.name}</h3>
              <p className="text-subtle mt-1 text-[13px] leading-relaxed">
                {screen.what}
              </p>
            </div>
          ))}
        </div>

        <div className="border-border border-t pt-6">
          <h3 className="text-[14px] font-medium">Not built yet</h3>
          <p className="text-subtle mt-1 text-[13px] leading-relaxed">
            These are not hidden behind a setting — they do not exist. They are
            listed so nobody goes looking.
          </p>
          <ul className="text-subtle mt-3 flex list-disc flex-col gap-1 pl-5 text-[13px]">
            {NOT_YET.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div className="border-border border-t pt-6">
          <h3 className="text-[14px] font-medium">Something wrong?</h3>
          <p className="text-subtle mt-1 text-[13px] leading-relaxed">
            Tell us what you expected to see and what you saw instead — and the
            time it happened, which is what makes it findable in the logs.
          </p>
          <Link
            href={supportHref()}
            {...(supportEmail() ? {} : { target: "_blank", rel: "noreferrer" })}
            className="text-foreground ease-power3-out mt-3 inline-block text-[13px] underline underline-offset-4 transition-opacity duration-150 hover:opacity-70"
          >
            {supportEmail() ?? `Contact ${providerName()}`}
          </Link>
        </div>
      </div>
    </section>
  );
}
