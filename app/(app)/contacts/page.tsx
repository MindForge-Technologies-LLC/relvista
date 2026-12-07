import ViewsControl from "@/components/_common/views-control";
import EmptyState from "@/components/_common/empty-state";
import UrlFilters from "@/components/_common/url-filters";
import PageHeader from "@/components/_common/page-header";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/_ui/table";
import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { companyChoices } from "@/lib/db/companies";
import { browseContacts } from "@/lib/db/contact-management";
import { contactFilters } from "@/lib/contact-filters";
import ContactEditor from "@/components/contacts/contact-editor";
import ContactTools from "@/components/contacts/contact-tools";

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireContext();
  if (!context) return null;
  const params = await searchParams;
  const filters = contactFilters(params);
  const [data, companies, billing] = await Promise.all([
    browseContacts(context.org.id, filters),
    companyChoices(context.org.id),
    billingFor(context.org.id),
  ]);
  const canEdit = context.org.role !== "viewer" && billing.writable;
  const query = Object.fromEntries(
    Object.entries(params).filter(
      (p): p is [string, string] => typeof p[1] === "string",
    ),
  );
  const pageLink = (page: number) =>
    `/contacts?${new URLSearchParams({ ...query, page: String(page) })}`;
  return (
    <section className="min-h-0 flex-1 overflow-auto p-6">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <PageHeader title="Contacts" />
        </div>
        {canEdit && <ContactEditor companies={companies} />}
        <ContactTools canEdit={canEdit} params={query} />
      </div>
      <div className="mb-3">
        <ViewsControl path="/contacts" allLabel="All contacts" />
      </div>
      <UrlFilters
        className="mb-5"
        search={{
          value: filters.q,
          label: "Search contacts",
          placeholder: "Name, email, title or account",
        }}
        resultLabel={`Show ${data.total} contacts`}
        resetKeys={["page"]}
        filters={[
          {
            name: "company",
            label: "Account",
            value: String(filters.company),
            defaultValue: "all",
            options: [
              { value: "all", label: "All accounts" },
              { value: "unlinked", label: "No account" },
              ...companies.map((c) => ({ value: String(c.id), label: c.name })),
            ],
          },
          {
            name: "sort",
            label: "Sort by",
            value: filters.sort,
            defaultValue: "name",
            options: [
              { value: "name", label: "Name" },
              { value: "company", label: "Account" },
              { value: "recent", label: "Recently updated" },
            ],
          },
          {
            name: "primary",
            label: "Contact",
            value: String(filters.primary),
            defaultValue: "false",
            options: [
              { value: "false", label: "All contacts" },
              { value: "true", label: "Primary only" },
            ],
          },
          {
            name: "archived",
            label: "Show",
            value: String(filters.archived),
            defaultValue: "false",
            options: [
              { value: "false", label: "Active contacts" },
              { value: "true", label: "Archived contacts" },
            ],
          },
        ]}
      />
      <p className="text-subtle mb-3 text-sm">
        {data.rows.length} of {data.total} matched · Page {filters.page}
        {!canEdit && " · Read-only"}
      </p>
      <div className="overflow-x-auto">
        <Table className="text-left">
          <TableHeader>
            <TableRow>
              {[
                "Name",
                "Account",
                "Title",
                "Email",
                "Phone",
                "Last activity",
              ].map((s) => (
                <TableHead
                  key={s}
                  className="border-border border-b p-3 font-normal"
                >
                  {s}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.rows.map((c) => (
              <TableRow key={c.id} className="border-border border-b">
                <TableCell className="p-3">
                  <Link className="underline" href={`/contacts/${c.id}`}>
                    {c.name}
                  </Link>
                  {c.isPrimary && (
                    <span className="text-subtle ml-2">Primary</span>
                  )}
                </TableCell>
                <TableCell className="p-3">{c.companyName ?? "—"}</TableCell>
                <TableCell className="p-3">{c.title ?? "—"}</TableCell>
                <TableCell className="p-3">
                  {c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : "—"}
                </TableCell>
                <TableCell className="p-3">{c.phone ?? "—"}</TableCell>
                <TableCell className="p-3">
                  {c.lastActivityAt?.slice(0, 10) ?? "No activity"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {/*
        Two different emptinesses, as on Companies. This said "No contacts
        match these filters" either way, which told a workspace on its first
        day that its filters were hiding something.
      */}
      {!data.total &&
        (Object.keys(query).length > 0 ? (
          <p className="text-subtle p-8 text-center text-[13px]">
            No contacts match these filters.
          </p>
        ) : (
          <EmptyState
            title="No contacts yet"
            actions={
              companies.length === 0
                ? [{ label: "Add an account first", href: "/companies" }]
                : []
            }
          >
            Contacts are the people at your accounts.{" "}
            {companies.length === 0
              ? "A contact belongs to an account, so start there."
              : "Use New contact above, or Import to bring a CSV — each row's company column is matched to an account you already have."}
          </EmptyState>
        ))}
      <nav aria-label="Contact pages" className="mt-4 flex gap-4 text-sm">
        {filters.page > 1 && (
          <Link href={pageLink(filters.page - 1)}>Previous</Link>
        )}
        {filters.page * 50 < data.total && (
          <Link href={pageLink(filters.page + 1)}>Next</Link>
        )}
      </nav>
    </section>
  );
}
