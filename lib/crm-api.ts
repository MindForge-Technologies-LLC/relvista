export const CRM_RESOURCES = [
  "companies",
  "contacts",
  "deals",
  "tasks",
] as const;
export type CrmResource = (typeof CRM_RESOURCES)[number];
export function isCrmResource(value: unknown): value is CrmResource {
  return (
    typeof value === "string" &&
    (CRM_RESOURCES as readonly string[]).includes(value)
  );
}
export const API_PROFILES = {
  intake: ["leads:write"],
  read: ["crm:read"],
  write: ["crm:read", "crm:write", "leads:write"],
} as const;
export type ApiProfile = keyof typeof API_PROFILES;
export const BULK_FIELDS: Record<CrmResource, string[]> = {
  companies: ["owner_id", "segment"],
  contacts: ["title", "company_id"],
  deals: ["owner_id", "stage_id", "expected_close"],
  tasks: ["assignee_id", "priority", "status", "due_on"],
};
