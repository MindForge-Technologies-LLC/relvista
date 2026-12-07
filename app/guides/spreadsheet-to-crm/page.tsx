import Link from "next/link";
import { PublicPage, Section } from "@/components/public/public-page";
import { MAX_IMPORT_ROWS } from "@/lib/import";
import { FREE_EDITOR_LIMIT } from "@/lib/pricing";
import { pageMetadata, SITE_NAME } from "@/lib/seo";

/*
 * Guide G1 from the Relvista SEO page plan (29 Nov 2026), written 30 Nov.
 *
 * The method comes first and stands on its own; Relvista appears only where
 * a step is done in the product. Every product statement is a Free-plan
 * feature checked in code: CSV import with a row-by-row preview
 * (lib/import.ts, MAX_IMPORT_ROWS), contact import matching on email,
 * account and contact merging, CSV and full-workspace export. No competitor
 * is named and no figure is claimed that the code does not set.
 */

export const metadata = pageMetadata({
  title: `How to move your sales spreadsheet into a CRM — ${SITE_NAME}`,
  description:
    "A step-by-step way to move a sales spreadsheet into a CRM: decide what to keep, split it into accounts, contacts and deals, import in order and check the totals.",
  path: "/guides/spreadsheet-to-crm",
});

export default function SpreadsheetToCrmGuide() {
  return (
    <PublicPage
      title="How to move your sales spreadsheet into a CRM"
      intro="Most small teams run sales from one spreadsheet until it stops working: rows for companies, columns for people, a status column nobody trusts. This is the order that moves it into a CRM without losing anything."
      updated="30 November 2026"
    >
      <Section title="1. Decide what is worth keeping">
        <p>
          Before you export anything, agree what the CRM should hold. Columns
          that nobody has filled in for months are not data, they are noise
          you will have to clean twice. Keep a copy of the original file
          untouched, so any question about what was there can be answered
          later.
        </p>
      </Section>

      <Section title="2. Split one sheet into three">
        <p>
          A sales spreadsheet usually mixes three different things in each
          row. A CRM keeps them apart, because they change at different
          speeds:
        </p>
        <ul>
          <li>
            <strong>Accounts</strong>: the companies you sell to. One row per
            company, with the company name written the same way every time.
          </li>
          <li>
            <strong>Contacts</strong>: the people at those companies, each tied
            to one account, with an email address where you have one.
          </li>
          <li>
            <strong>Deals</strong>: each specific opportunity, with its value,
            stage, owner and expected close date. One company can have several.
          </li>
        </ul>
        <p>
          Make three files. If a company appears under two spellings, fix it
          now: it is far easier in a spreadsheet than after import.
        </p>
      </Section>

      <Section title="3. Set up your stages before importing deals">
        <p>
          Deals are imported into stages, so the stages have to exist first.
          Write down how a deal actually moves for your team, from first
          conversation to won or lost, and create one stage for each step a
          buyer actually takes. Map every value in your old status column to
          one of them.
        </p>
      </Section>

      <Section title="4. Import in order: accounts, then contacts, then deals">
        <p>
          Contacts and deals point at accounts, so accounts go in first. Then
          contacts, then deals. Start with five or ten rows of each file, look
          at the result, and only then import the rest.
        </p>
        <p>
          In {SITE_NAME}, each import shows every row before anything is
          written, with the problems marked, so a bad column is caught in the
          preview rather than in the data. One import takes up to{" "}
          {MAX_IMPORT_ROWS} rows. Importing contacts again updates the people
          it can match by email instead of creating duplicates. For deals, the
          company and stage, and any pipeline or owner you name, must match
          records that already exist, and amounts are in US dollars.
        </p>
      </Section>

      <Section title="5. Check the totals against the spreadsheet">
        <p>
          Add up the open pipeline in the old file and compare it with the
          CRM. Count the accounts and deals on both sides. If the numbers
          differ, find out why before anyone starts working in the new
          system: once people are editing, the original file stops being a
          reliable comparison.
        </p>
        <p>
          Duplicates that slipped through can be merged afterwards in{" "}
          {SITE_NAME}, keeping the history of both records.
        </p>
      </Section>

      <Section title="6. Retire the spreadsheet">
        <p>
          Two sources of truth is worse than one bad one. Once the totals
          agree, mark the spreadsheet read-only and say so to the team.
          Anything that still needs a spreadsheet can come from an export:
          companies and filtered contacts export to CSV, and owners can export
          the whole workspace at any time.
        </p>
      </Section>

      <Section title="A short checklist">
        <ul>
          <li>Original file copied and kept untouched</li>
          <li>Unused columns dropped, company names made consistent</li>
          <li>Three files: accounts, contacts, deals</li>
          <li>Stages created, old statuses mapped to them</li>
          <li>A small test import of each file checked by eye</li>
          <li>Totals and counts compared with the original</li>
          <li>Spreadsheet made read-only</li>
        </ul>
        <p>
          {SITE_NAME} is free for up to {FREE_EDITOR_LIMIT} editors, with
          viewers free on every plan. See <Link href="/pricing">pricing</Link>,
          or the next step once the data is in:{" "}
          <Link href="/guides/weekly-sales-pipeline-review">
            a weekly pipeline review
          </Link>
          .
        </p>
      </Section>
    </PublicPage>
  );
}
