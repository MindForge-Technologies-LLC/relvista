import "server-only";
import { withOrg } from "./client";
import { id, text } from "@/lib/validation";

export type ConversationInput = {
  companyId: number | null;
  contactId: number | null;
  dealId: number | null;
  kind: "call" | "meeting" | "note";
  subject: string;
  body: string;
  occurredAt: string;
};

export async function recordConversation(
  orgId: number,
  actor: number,
  input: ConversationInput,
) {
  if (
    !input ||
    ![input.companyId, input.contactId, input.dealId].every(
      (v) => v === null || id(v),
    ) ||
    ![input.companyId, input.contactId, input.dealId].some(Boolean) ||
    !["call", "meeting", "note"].includes(input.kind) ||
    !text(input.subject, 200, true) ||
    !text(input.body, 10000) ||
    !Number.isFinite(Date.parse(input.occurredAt)) ||
    Date.parse(input.occurredAt) > Date.now() + 60000
  )
    return { ok: false as const, error: "Check the activity fields and time." };
  return withOrg(
    orgId,
    async (tx) => {
      // Resolve the account from the linked records; never trust an unrelated
      // account supplied alongside a legitimate contact or deal.
      let account = input.companyId;
      for (const [table, recordId] of [
        ["deals", input.dealId],
        ["contacts", input.contactId],
      ] as const) {
        if (recordId === null) continue;
        const row = (
          await tx.query<{ company_id: string | null }>(
            `SELECT company_id FROM ${table} WHERE id=$1 AND deleted_at IS NULL FOR SHARE`,
            [recordId],
          )
        ).rows[0];
        if (!row || (account !== null && Number(row.company_id) !== account))
          return {
            ok: false as const,
            error: "Choose records belonging to the same account.",
          };
        if (row.company_id !== null) account = Number(row.company_id);
      }
      if (
        account !== null &&
        !(
          await tx.query(
            "SELECT id FROM companies WHERE id=$1 AND deleted_at IS NULL FOR SHARE",
            [account],
          )
        ).rowCount
      )
        return { ok: false as const, error: "That account is unavailable." };
      await tx.query(
        `INSERT INTO activities(org_id,user_id,company_id,contact_id,deal_id,kind,subject,body,occurred_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::timestamptz)`,
        [
          orgId,
          actor,
          account,
          input.contactId,
          input.dealId,
          input.kind,
          input.subject.trim(),
          input.body,
          input.occurredAt,
        ],
      );
      return { ok: true as const };
    },
    actor,
  );
}

export async function conversationOptions(orgId: number) {
  return withOrg(orgId, async (tx) => ({
    companies: (
      await tx.query<{ id: number; name: string }>(
        "SELECT id::float8 AS id,name FROM companies WHERE deleted_at IS NULL ORDER BY name",
      )
    ).rows,
    contacts: (
      await tx.query<{ id: number; name: string; companyId: number | null }>(
        'SELECT id::float8 AS id,name,company_id::float8 AS "companyId" FROM contacts WHERE deleted_at IS NULL ORDER BY name',
      )
    ).rows,
    deals: (
      await tx.query<{ id: number; name: string; companyId: number }>(
        'SELECT d.id::float8 AS id,d.name,d.company_id::float8 AS "companyId" FROM deals d JOIN companies c ON c.id=d.company_id WHERE d.deleted_at IS NULL AND c.deleted_at IS NULL ORDER BY d.name',
      )
    ).rows,
  }));
}
