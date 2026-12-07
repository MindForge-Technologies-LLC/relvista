import Link from "next/link";
import { PublicPage, Section } from "@/components/public/public-page";
import { pageMetadata, SITE_NAME } from "@/lib/seo";
import { LEGAL_UPDATED, supportHref, supportLabel } from "@/lib/company";

/*
 * Written from the code, for the person filling in a security questionnaire.
 *
 * Every statement here is something the repository enforces and a test
 * checks; the file each one comes from is named in a comment, so the page
 * can be re-verified rather than trusted. What is not true is not here:
 * there is no certification, no penetration test and no SSO, and the page
 * says so rather than leaving a gap for the reader to fill optimistically.
 */

export const metadata = pageMetadata({
  title: `Security — ${SITE_NAME}`,
  description:
    "How workspace data is isolated, encrypted, recorded and backed up, and what is not in place yet.",
  path: "/security",
});

export default function SecurityPage() {
  return (
    <PublicPage
      title="Security"
      intro="How your workspace's data is kept apart from everyone else's, what is encrypted, what cannot be rewritten, and what is not in place yet."
      updated={LEGAL_UPDATED}
    >
      {/* db/migrations/0001_tenancy.sql, tests/db/isolation.test.ts */}
      <Section title="Every workspace is isolated by the database">
        <p>
          Each workspace&apos;s records carry its id, and PostgreSQL row-level
          security is <strong>enabled and forced</strong> on every one of those
          tables. The application connects as a database role that owns
          nothing, is not a superuser and cannot bypass those policies.
        </p>
        <p>
          So isolation does not depend on every query remembering a filter. A
          query that forgets returns nothing, not someone else&apos;s data. A
          test discovers every table from the database catalog and fails if
          one is ever added without a policy, and the application refuses to
          serve if the role it connects as could bypass them.
        </p>
      </Section>

      {/* AGENTS.md rule 6; migrations granting SELECT/INSERT without DELETE */}
      <Section title="History cannot be edited or deleted">
        <p>
          The application has no permission to delete any customer record;
          removing something archives it. Activities, deal stage and date
          changes, and the audit log are append-only at the database level. The
          deal-change log and the audit log are written only by database
          triggers, so the application can read its own history but cannot
          author or alter it. &ldquo;Who moved this close date, and
          when&rdquo; has one answer.
        </p>
      </Section>

      {/* lib/secrets.ts, lib/stripe.ts, Clerk */}
      <Section title="Encryption and credentials">
        <ul>
          <li>All traffic is served over HTTPS; the database is encrypted at rest by the provider.</li>
          <li>
            Connected mailbox credentials and queued outgoing email are
            additionally encrypted with AES-GCM under a key held only in the
            deployment&apos;s secret store.
          </li>
          <li>API keys and invitation links are stored as hashes, never as the key itself.</li>
          <li>Passwords are handled by Clerk, the identity provider. This product has no password column.</li>
          <li>Card details go to Stripe&apos;s hosted checkout and never reach this application.</li>
        </ul>
      </Section>

      {/* lib/integrations, lib/db/crm-api.ts, lib/db/action-rate-limit.ts */}
      <Section title="Access inside a workspace">
        <ul>
          <li>Roles — owner, admin, member and viewer — are enforced on the server for every action, not only hidden in the interface.</li>
          <li>A connected mailbox is private to the person who connected it; nothing from it enters shared history unless they choose to share it.</li>
          <li>API keys are scoped (read, read/write, or lead intake only), expire after 90 days, are rate-limited, and stop working when the person who created them leaves or loses admin rights.</li>
          <li>Changes to roles, pipelines, fields and billing are recorded in an audit log owners can read.</li>
          <li>Invitations, mailbox actions, exports and billing changes are rate-limited per person.</li>
        </ul>
      </Section>

      {/* .github/workflows/database-backup.yml, docs/RUNBOOK.md §7 */}
      <Section title="Backups and recovery">
        <p>
          The database is copied daily in two ways: a point-in-time branch kept
          for seven days, and an encrypted export stored outside the database
          provider (on GitHub) for thirty days. Restores from both have been rehearsed and
          checked table by table against the source.
        </p>
      </Section>

      {/* lib/db/workspace-export.ts, scripts/close-workspace.mjs */}
      <Section title="Your data stays yours">
        <p>
          An owner or admin can export the whole workspace — accounts, people, deals,
          tasks, activity and history — at any time, including after a trial
          or subscription ends. Closing a workspace erases it; see the{" "}
          <Link href="/privacy">privacy notice</Link> for exactly what that
          does and does not reach.
        </p>
      </Section>

      <Section title="What is not in place yet">
        <ul>
          <li>No SOC 2, ISO 27001 or similar certification.</li>
          <li>No independent penetration test has been carried out.</li>
          <li>No single sign-on (SAML) or directory provisioning.</li>
          <li>Data is hosted in the EU (Frankfurt) only; there is no choice of region.</li>
        </ul>
      </Section>

      <Section title="Reporting a security issue">
        <p>
          Write to <a href={supportHref()}>{supportLabel()}</a> with
          &ldquo;Security&rdquo; in the subject. Please do not test against
          other customers&apos; workspaces.
        </p>
      </Section>
    </PublicPage>
  );
}
