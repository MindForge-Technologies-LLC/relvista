import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/_ui/table";
import Tag from "@/components/_ui/tag";
import type { ContactRow } from "@/lib/db/contacts";
import { formatCloseDate } from "@/lib/deals";

/**
 * People, one row each.
 *
 * Deliberately plain: name, role, account, how to reach them, when they were
 * last touched. No derived score and no invented health metric — every cell
 * is a column or the absence of one.
 */
export default function ContactsTable({
  contacts,
}: {
  contacts: ContactRow[];
}) {
  if (contacts.length === 0) {
    return (
      <section className="flex min-h-0 flex-1 items-center justify-center px-6 py-12">
        <div className="max-w-sm text-center">
          <h2 className="caption-style font-medium">No contacts yet</h2>
          <p className="text-subtle mt-2 text-[13px] leading-relaxed">
            Contacts are the people at your accounts. Add one from a company,
            and whoever signs gets marked as the primary contact — or import a
            CSV, which matches each row&rsquo;s company column to an account you
            already have.
          </p>
        </div>
      </section>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <Table className="border-collapse">
        <TableHeader className="bg-background sticky top-0 z-10">
          <TableRow className="border-border text-subtle caption-style border-b text-left">
            <TableHead className="px-4 py-2.5 font-normal">Name</TableHead>
            <TableHead className="px-4 py-2.5 font-normal">Title</TableHead>
            <TableHead className="px-4 py-2.5 font-normal">Company</TableHead>
            <TableHead className="px-4 py-2.5 font-normal">Email</TableHead>
            <TableHead className="px-4 py-2.5 font-normal">Phone</TableHead>
            <TableHead className="px-4 py-2.5 font-normal">
              Last activity
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {contacts.map((contact) => (
            <TableRow
              key={contact.id}
              className="border-border hover:bg-card/60 border-b"
            >
              <TableCell className="px-4 py-2.5">
                <span className="flex items-center gap-2">
                  {contact.name}
                  {contact.isPrimary && (
                    <Tag tone="neutral" size="sm">
                      Primary
                    </Tag>
                  )}
                </span>
              </TableCell>
              <TableCell className="text-subtle px-4 py-2.5">
                {contact.title ?? "—"}
              </TableCell>
              <TableCell className="px-4 py-2.5">
                {contact.companyName ?? "—"}
              </TableCell>
              <TableCell className="text-subtle px-4 py-2.5">
                {contact.email ? (
                  <a
                    className="hover:text-foreground"
                    href={`mailto:${contact.email}`}
                  >
                    {contact.email}
                  </a>
                ) : (
                  "—"
                )}
              </TableCell>
              <TableCell className="text-subtle px-4 py-2.5">
                {contact.phone ? (
                  <a
                    className="hover:text-foreground"
                    href={`tel:${contact.phone}`}
                  >
                    {contact.phone}
                  </a>
                ) : (
                  "—"
                )}
              </TableCell>
              <TableCell className="text-subtle px-4 py-2.5 tabular-nums">
                {contact.lastActivityAt
                  ? formatCloseDate(
                      contact.lastActivityAt.toISOString().slice(0, 10),
                    )
                  : "Never"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
