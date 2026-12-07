import { id, text } from "./validation";
export type LeadFormInput = {
  title: string;
  description: string;
  source: string;
  ownerId: number | null;
  showCompany: boolean;
  showNotes: boolean;
  privacyUrl: string;
  successMessage: string;
};
export type LeadForm = LeadFormInput & {
  id: number;
  publicId: string;
  enabled: boolean;
  revision: number;
};
export function validLeadForm(v: LeadFormInput) {
  if (
    !v ||
    !text(v.title, 120, true) ||
    !text(v.description, 2000) ||
    !text(v.source, 200, true) ||
    !text(v.successMessage, 500, true) ||
    !text(v.privacyUrl, 1000, true) ||
    typeof v.showCompany !== "boolean" ||
    typeof v.showNotes !== "boolean" ||
    (v.ownerId !== null && !id(v.ownerId))
  )
    return false;
  try {
    const url = new URL(v.privacyUrl);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}
