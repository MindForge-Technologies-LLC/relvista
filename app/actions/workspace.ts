"use server";

import { readContext } from "@/lib/auth/context";
import { rememberWorkspace } from "@/lib/auth/workspace";

export async function switchWorkspaceAction(slug: string) {
  if (typeof slug !== "string" || slug.length < 3 || slug.length > 100) {
    return { ok: false as const, error: "That workspace is not available." };
  }
  const context = await readContext(slug);
  if (!context) return { ok: false as const, error: "That workspace is not available." };
  await rememberWorkspace(context.org.slug);
  return { ok: true as const };
}
