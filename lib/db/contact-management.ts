import "server-only";
import { withOrg } from "./client";
import { auditRows } from "./audit";
import { contactFilters, type ContactFilters } from "@/lib/contact-filters";

export type ManagedContact = {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  companyId: number | null;
  companyName: string | null;
  isPrimary: boolean;
  revision: number;
  archived: boolean;
  lastActivityAt: string | null;
};
export type ContactInput = {
  name: string;
  email: string;
  phone: string;
  title: string;
  companyId: number | null;
  isPrimary: boolean;
};
const SELECT = `SELECT c.id::float8 AS id, c.name, c.email, c.phone, c.title, c.company_id::float8 AS "companyId",
  co.name AS "companyName", c.is_primary AS "isPrimary", c.revision, (c.deleted_at IS NOT NULL) AS archived,
  (SELECT max(a.occurred_at)::text FROM activities a WHERE a.contact_id = c.id) AS "lastActivityAt"
  FROM contacts c LEFT JOIN companies co ON co.id = c.company_id`;
function conditions(f: ContactFilters) {
  // strpos treats %, _ and backslashes literally, unlike an unescaped LIKE.
  return {
    sql: `(c.deleted_at IS NOT NULL) = $1 AND ($2 = '' OR strpos(lower(concat_ws(' ', c.name, c.email, c.title, co.name)), lower($2)) > 0)
    AND ($3::bigint IS NULL OR c.company_id = $3) AND (NOT $4::boolean OR c.company_id IS NULL)
    AND (NOT $5::boolean OR c.is_primary)`,
    values: [
      f.archived,
      f.q,
      typeof f.company === "number" ? f.company : null,
      f.company === "unlinked",
      f.primary,
    ],
  };
}
export async function browseContacts(
  orgId: number,
  filters = contactFilters({}),
  exporting = false,
) {
  return withOrg(orgId, async (tx) => {
    const f = conditions(filters);
    const order =
      filters.sort === "company"
        ? "co.name ASC NULLS LAST, c.name"
        : filters.sort === "recent"
          ? "c.updated_at DESC"
          : "lower(c.name)";
    // One snapshot covers totals and the page, including an empty page.
    const result = await tx.query<{ rows: ManagedContact[]; total: number }>(
      `WITH matches AS (${SELECT} WHERE ${f.sql}),
      page AS (${SELECT} WHERE ${f.sql} ORDER BY ${order}, c.id LIMIT $6 OFFSET $7)
      SELECT (SELECT count(*)::int FROM matches) AS total, coalesce((SELECT jsonb_agg(page) FROM page), '[]') AS rows`,
      [
        ...f.values,
        exporting ? 10001 : 50,
        exporting ? 0 : (filters.page - 1) * 50,
      ],
    );
    return result.rows[0];
  });
}
export async function contactDetail(orgId: number, contactId: number) {
  return withOrg(orgId, async (tx) => {
    const result = await tx.query<ManagedContact>(`${SELECT} WHERE c.id = $1`, [
      contactId,
    ]);
    if (!result.rows[0]) return null;
    const activities = await tx.query<{
      id: string;
      subject: string | null;
      body: string | null;
      occurred_at: Date;
    }>(
      "SELECT id, subject, body, occurred_at FROM activities WHERE (contact_id = $1 OR contact_id IN (SELECT id FROM contacts WHERE merged_into_id=$1)) ORDER BY occurred_at DESC, id DESC LIMIT 50",
      [contactId],
    );
    // Tasks about this person (migration 0058), open ones first.
    const tasks = await tx.query<{
      id: string;
      title: string;
      due: string | null;
      done: boolean;
      assignee: string | null;
    }>(
      `SELECT t.id, t.title, to_char(t.due_on, 'YYYY-MM-DD') AS due,
              t.completed_at IS NOT NULL AS done, u.name AS assignee
         FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
        WHERE t.contact_id = $1 AND t.deleted_at IS NULL
        ORDER BY t.completed_at IS NOT NULL, t.due_on NULLS LAST, t.id DESC
        LIMIT 50`,
      [contactId],
    );
    return {
      contact: result.rows[0],
      history: await auditRows(tx, "contacts", contactId),
      activities: activities.rows,
      tasks: tasks.rows,
    };
  });
}
export async function saveContact(
  orgId: number,
  actor: number,
  input: ContactInput,
  existing?: { id: number; revision: number },
) {
  return withOrg(
    orgId,
    async (tx) => {
      // Serialize primary-contact replacement and restore within a workspace.
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `contacts:${orgId}`,
      ]);
      if (existing) {
        const found = await tx.query(
          "SELECT id FROM contacts WHERE id = $1 AND revision = $2 AND deleted_at IS NULL FOR UPDATE",
          [existing.id, existing.revision],
        );
        if (!found.rowCount)
          return {
            ok: false as const,
            error:
              "This contact changed or was archived. Reload before editing.",
          };
      }
      if (input.companyId !== null) {
        const found = await tx.query(
          "SELECT id FROM companies WHERE id = $1 AND deleted_at IS NULL FOR SHARE",
          [input.companyId],
        );
        if (!found.rowCount)
          return {
            ok: false as const,
            error: "Choose a live account in this workspace.",
          };
        if (input.isPrimary)
          await tx.query(
            "UPDATE contacts SET is_primary = false WHERE company_id = $1 AND is_primary AND deleted_at IS NULL AND id <> $2",
            [input.companyId, existing?.id ?? 0],
          );
      }
      const values = [
        input.name.trim(),
        input.email.trim() || null,
        input.phone.trim() || null,
        input.title.trim() || null,
        input.companyId,
        input.isPrimary,
      ];
      const result = existing
        ? await tx.query<{ id: string }>(
            `UPDATE contacts SET name=$1,email=$2,phone=$3,title=$4,company_id=$5,is_primary=$6 WHERE id=$7 RETURNING id`,
            [...values, existing.id],
          )
        : await tx.query<{ id: string }>(
            `INSERT INTO contacts(name,email,phone,title,company_id,is_primary,org_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
            [...values, orgId],
          );
      return { ok: true as const, id: Number(result.rows[0].id) };
    },
    actor,
  );
}
export async function archiveContact(
  orgId: number,
  actor: number,
  contactId: number,
  revision: number,
  archived: boolean,
) {
  return withOrg(
    orgId,
    async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `contacts:${orgId}`,
      ]);
      // Restoring does not silently replace the current primary contact.
      if (!archived) {
        const conflict = await tx.query(
          `SELECT 1 FROM contacts c JOIN contacts p ON p.company_id = c.company_id AND p.id <> c.id
        WHERE c.id=$1 AND c.is_primary AND p.is_primary AND p.deleted_at IS NULL`,
          [contactId],
        );
        if (conflict.rowCount)
          return {
            ok: false as const,
            error:
              "This account already has a primary contact. Clear its primary flag before restoring this contact.",
          };
      }
      const result = await tx.query(
        `UPDATE contacts SET deleted_at = CASE WHEN $3 THEN now() ELSE NULL END
      WHERE id=$1 AND revision=$2 AND merged_into_id IS NULL AND (deleted_at IS NOT NULL) <> $3`,
        [contactId, revision, archived],
      );
      return result.rowCount
        ? { ok: true as const }
        : {
            ok: false as const,
            error: "This contact changed. Reload before trying again.",
          };
    },
    actor,
  );
}
