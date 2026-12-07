"use server";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import {
  savePipelineSettings,
  type PipelineSettings,
} from "@/lib/db/pipeline-settings";
export async function savePipelineSettingsAction(input: PipelineSettings) {
  const gate = await writeContext(true);
  if (!gate.ok) return gate;
  const r = await savePipelineSettings(
    gate.context.org.id,
    gate.context.user.id,
    input,
  );
  if (r.ok) refresh();
  return r;
}
