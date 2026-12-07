import "server-only";
import { withOrg } from "@/lib/db/client";
import { insertNotification } from "@/lib/db/notifications";

/**
 * People, with the account they belong to and when they were last touched.
 *
 * `last_activity_at` is a lateral subquery rather than a join, for the same
 * reason the companies list uses them: joining contacts to activities
 * multiplies rows, and a contact with twelve activities would otherwise
 * appear twelve times.
 */

export type ContactRow = {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  isPrimary: boolean;
  companyId: number | null;
  companyName: string | null;
  lastActivityAt: Date | null;
};

type DbContact = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  is_primary: boolean;
  company_id: string | null;
  company_name: string | null;
  last_activity_at: Date | null;
};

export async function listContacts(orgId: number): Promise<ContactRow[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<DbContact>(
      `SELECT c.id, c.name, c.email, c.phone, c.title, c.is_primary,
              c.company_id, co.name AS company_name,
              a.last_activity_at
         FROM contacts c
         LEFT JOIN companies co
           ON co.id = c.company_id AND co.deleted_at IS NULL
         LEFT JOIN LATERAL (
           SELECT act.occurred_at AS last_activity_at
             FROM activities act
            WHERE act.contact_id = c.id
            ORDER BY act.occurred_at DESC
            LIMIT 1
         ) a ON true
        WHERE c.deleted_at IS NULL
        -- Decision makers first, then alphabetical: the ordering a rep scans.
        ORDER BY c.is_primary DESC, c.name
        LIMIT 500`,
    );

    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      email: r.email,
      phone: r.phone,
      title: r.title,
      isPrimary: r.is_primary,
      companyId: r.company_id === null ? null : Number(r.company_id),
      companyName: r.company_name,
      lastActivityAt: r.last_activity_at,
    }));
  });
}

/**
 * Every contact email already in the workspace.
 *
 * The import preview needs to say "you already have forty of these" before
 * the button is pressed rather than after. Addresses only, and only the
 * living: a contact that was removed has given its address back.
 */
export async function contactEmails(orgId: number): Promise<string[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{ email: string }>(
      `SELECT email FROM contacts
        WHERE deleted_at IS NULL AND email IS NOT NULL AND email <> ''`,
    );
    return rows.map((row) => row.email);
  });
}

/**
 * Importing a file of people.
 *
 * One transaction for the whole file, for the same reason the companies
 * import takes one: a half-written import is the worst outcome available,
 * because nobody can tell which rows landed and re-running duplicates
 * whatever did.
 *
 * `companyId` is already resolved — the caller matched the name against
 * this organisation's accounts, and anything it could not match arrives
 * null rather than inventing an account from a spelling.
 */
export type ImportContactInput = {
  name: string;
  email: string | null;
  title: string | null;
  phone: string | null;
  companyId: number | null;
  isPrimary: boolean;
};

export async function importContacts(
  orgId: number,
  userId: number,
  rows: ImportContactInput[],
): Promise<{ imported: number; linked: number }> {
  if (rows.length === 0) return { imported: 0, linked: 0 };

  return withOrg(
    orgId,
    async (tx) => {
      /*
       * Two statements for the whole file rather than two per row.
       *
       * It was a SELECT and an INSERT per contact, so a 500-row file cost a
       * thousand round trips inside one transaction — from a Worker that is
       * placed next to the database but still pays for each one, holding
       * row locks the whole time. Triggers and constraints still fire per
       * row; only the round trips are batched.
       *
       * The company ids are still checked against this tenant rather than
       * trusted. RLS would already hide another organisation's row, so this
       * turns a foreign-key error that aborts the whole file into a contact
       * arriving unlinked.
       */
      const requested = [
        ...new Set(
          rows.flatMap((r) => (r.companyId === null ? [] : [r.companyId])),
        ),
      ];
      const live = new Set(
        requested.length
          ? (
              await tx.query<{ id: string }>(
                `SELECT id FROM companies WHERE id = ANY($1::bigint[]) AND deleted_at IS NULL`,
                [requested],
              )
            ).rows.map((r) => Number(r.id))
          : [],
      );
      const companyIds = rows.map((r) =>
        r.companyId !== null && live.has(r.companyId) ? r.companyId : null,
      );
      const linked = companyIds.filter((id) => id !== null).length;

      await tx.query(
        `INSERT INTO contacts (org_id, company_id, name, email, phone, title, is_primary)
         SELECT $1, c.company_id, c.name, c.email, c.phone, c.title, c.is_primary
           FROM unnest($2::bigint[], $3::text[], $4::text[], $5::text[], $6::text[], $7::boolean[])
                WITH ORDINALITY AS c(company_id, name, email, phone, title, is_primary, ord)
          ORDER BY c.ord`,
        [
          orgId,
          companyIds,
          rows.map((r) => r.name),
          rows.map((r) => r.email),
          rows.map((r) => r.phone),
          rows.map((r) => r.title),
          rows.map((r) => r.isPrimary),
        ],
      );

      await insertNotification(tx, orgId, {
        kind: "update",
        actorId: userId,
        // Not pinned to a company: an import of people across twelve
        // accounts belongs to none of them.
        companyId: null,
        message:
          rows.length === 1
            ? `imported ${rows[0]!.name}`
            : `imported ${rows.length} contacts`,
      });

      return { imported: rows.length, linked };
    },
    userId,
  );
}

/**
 * Update existing contacts from an import, matched by email (case-insensitive).
 * Blank cells leave the field as it was; an account is only set when the row
 * matched one. One statement for the whole file, in one transaction, so a
 * partial update cannot happen. Returns how many contacts changed.
 */
export async function updateContactsByEmail(
  orgId: number,
  userId: number,
  rows: (ImportContactInput & { email: string })[],
): Promise<number> {
  if (rows.length === 0) return 0;
  return withOrg(
    orgId,
    async (tx) => {
      const { rowCount } = await tx.query(
        `UPDATE contacts c
            SET name = coalesce(nullif(u.name, ''), c.name),
                title = coalesce(u.title, c.title),
                phone = coalesce(u.phone, c.phone),
                company_id = CASE
                  WHEN u.company_id IS NOT NULL
                   AND EXISTS (SELECT 1 FROM companies k WHERE k.id = u.company_id AND k.deleted_at IS NULL)
                  THEN u.company_id ELSE c.company_id END,
                updated_at = now()
           FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::bigint[])
                AS u(email, name, title, phone, company_id)
          WHERE lower(c.email) = lower(u.email) AND c.deleted_at IS NULL`,
        [
          rows.map((r) => r.email),
          rows.map((r) => r.name),
          rows.map((r) => r.title),
          rows.map((r) => r.phone),
          rows.map((r) => r.companyId),
        ],
      );
      if (rowCount)
        await insertNotification(tx, orgId, {
          kind: "update",
          actorId: userId,
          companyId: null,
          message: `updated ${rowCount} contact${rowCount === 1 ? "" : "s"} from an import`,
        });
      return rowCount ?? 0;
    },
    userId,
  );
}
