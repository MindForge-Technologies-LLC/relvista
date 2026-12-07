import { timingSafeEqual } from "node:crypto";
export function validJobAuthorization(
  header: string | null,
  secret = process.env.CRM_JOB_SECRET,
) {
  if (!secret || secret.length < 32) return false;
  const expected = Buffer.from(`Bearer ${secret}`),
    provided = Buffer.from(header ?? "");
  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  );
}
