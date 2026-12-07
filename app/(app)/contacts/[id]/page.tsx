import FavoriteButton from "@/components/_common/favorite-button";
import { isFavorite } from "@/lib/db/saved-views";
import RecordProfile from "@/components/_common/record-profile";
import Attachments from "@/components/_common/attachments";
import { contactProfile } from "@/lib/db/profiles";
import CustomFields from "@/components/_common/custom-fields";
import PageHeader from "@/components/_common/page-header";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { companyChoices } from "@/lib/db/companies";
import { contactDetail } from "@/lib/db/contact-management";
import ContactEditor from "@/components/contacts/contact-editor";
import AuditLog from "@/components/_common/audit-log";
import { id as validId } from "@/lib/validation";
export default async function ContactPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await requireContext();
  if (!context) return null;
  const id = Number((await params).id);
  if (!validId(id)) notFound();
  const [detail, companies, billing, starred, profile] = await Promise.all([
    contactDetail(context.org.id, id),
    companyChoices(context.org.id),
    billingFor(context.org.id),
    isFavorite(context.org.id, context.user.id, "contact", id),
    contactProfile(context.org.id, id),
  ]);
  if (!detail) notFound();
  const c = detail.contact;
  return (
    <section className="min-h-0 flex-1 overflow-auto p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <Link href="/contacts" className="text-[13px] underline">
          All contacts
        </Link>
        <PageHeader
          title={
            <>
              {c.name}
              {c.archived ? " (archived)" : ""}
            </>
          }
        />
        <FavoriteButton kind="contact" id={c.id} on={starred} label={c.name} />
        <p>
          {c.title ?? "No title"} · {c.companyName ?? "No account"}
          {c.isPrimary ? " · Primary contact" : ""}
        </p>
        <p>
          {c.email ?? "No email"} · {c.phone ?? "No phone"}
        </p>
        {context.org.role !== "viewer" && billing.writable && (
          <ContactEditor key={c.revision} contact={c} companies={companies} />
        )}
        {profile && (
          <div className="max-w-md">
            <h3 className="mb-1 font-medium">Profile</h3>
            <RecordProfile
              key={profile.revision}
              kind="contact"
              id={c.id}
              initial={profile}
              canEdit={billing.writable && context.org.role !== "viewer"}
            />
          </div>
        )}
        <CustomFields
          key={c.id}
          entity="contacts"
          record={c.id}
          canEdit={billing.writable && context.org.role !== "viewer"}
        />
        <div className="max-w-md">
          <h3 className="mb-1 font-medium">Files</h3>
          <Attachments
            kind="contact"
            id={c.id}
            canEdit={billing.writable && context.org.role !== "viewer" && !c.archived}
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-medium">Tasks</h3>
          {context.org.role !== "viewer" && billing.writable && !c.archived && (
            <Link
              href={`/tasks/new?contact=${c.id}`}
              className="text-[13px] underline"
            >
              New task for {c.name}
            </Link>
          )}
        </div>
        {detail.tasks.length === 0 ? (
          <p className="text-subtle text-[13px]">No tasks about this person.</p>
        ) : (
          <ul className="divide-border divide-y text-[13px]">
            {detail.tasks.map((t) => (
              <li key={t.id} className="flex flex-wrap gap-x-3 py-1.5">
                <Link
                  href={`/tasks/${t.id}`}
                  className={t.done ? "text-subtle line-through" : "underline"}
                >
                  {t.title}
                </Link>
                <span className="text-subtle">
                  {[t.due ? `due ${t.due}` : null, t.assignee ?? "Unassigned"]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        )}
        <h3 className="font-medium">Activity</h3>
        {!detail.activities.length && (
          <p className="text-subtle text-[13px]">No recorded activity.</p>
        )}
        {detail.activities.map((a) => (
          <article
            key={a.id}
            className="bg-card border-border rounded-xl border p-3"
          >
            <p>{a.subject}</p>
            <p className="text-[13px]">{a.body}</p>
            <time className="text-subtle text-xs">
              {a.occurred_at.toISOString()}
            </time>
          </article>
        ))}
        <h3 className="font-medium">Change history</h3>
        <AuditLog events={detail.history} />
      </div>
    </section>
  );
}
