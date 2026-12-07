"use server";

import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import {
  companyProfile,
  saveCompanyProfile,
  saveContactProfile,
  type CompanyProfile,
} from "@/lib/db/profiles";

export async function loadCompanyProfileAction(
  id: unknown,
): Promise<{ ok: true; profile: CompanyProfile } | { ok: false; error: string }> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0)
    return { ok: false, error: "That is not an account." };
  const profile = await companyProfile(context.org.id, id);
  return profile ? { ok: true, profile } : { ok: false, error: "That account is unavailable." };
}

function ids(id: unknown, revision: unknown) {
  return (
    typeof id === "number" &&
    Number.isSafeInteger(id) &&
    id > 0 &&
    typeof revision === "number" &&
    Number.isSafeInteger(revision)
  );
}

export async function saveCompanyProfileAction(id: unknown, revision: unknown, input: unknown) {
  const context = await requireContext();
  if (!context) return { ok: false as const, error: "You are not signed in." };
  if (!ids(id, revision) || !input || typeof input !== "object")
    return { ok: false as const, error: "Invalid request." };
  const result = await saveCompanyProfile(
    context.org.id,
    context.user.id,
    context.org.role,
    id as number,
    revision as number,
    input as Record<string, unknown>,
  );
  if (result.ok) refresh();
  return result;
}

export async function saveContactProfileAction(id: unknown, revision: unknown, input: unknown) {
  const context = await requireContext();
  if (!context) return { ok: false as const, error: "You are not signed in." };
  if (!ids(id, revision) || !input || typeof input !== "object")
    return { ok: false as const, error: "Invalid request." };
  const result = await saveContactProfile(
    context.org.id,
    context.user.id,
    context.org.role,
    id as number,
    revision as number,
    input as Record<string, unknown>,
  );
  if (result.ok) refresh();
  return result;
}
