"use server";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import { loadSampleData, removeSampleData } from "@/lib/db/sample-data";

/*
 * Owners and admins only. Loading writes five accounts into the workspace and
 * removing archives them along with anything added to them since, and neither
 * is something a member should be able to do to everybody else's pipeline.
 */
export async function loadSampleDataAction() {
  const gate = await writeContext(true);
  if (!gate.ok) return gate;
  const result = await loadSampleData(
    gate.context.org.id,
    gate.context.user.id,
  );
  if (result.ok) refresh();
  return result;
}

export async function removeSampleDataAction() {
  const gate = await writeContext(true);
  if (!gate.ok) return gate;
  const result = await removeSampleData(
    gate.context.org.id,
    gate.context.user.id,
  );
  if (result.ok) refresh();
  return result;
}
