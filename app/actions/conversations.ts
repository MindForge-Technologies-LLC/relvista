"use server";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import {
  recordConversation,
  type ConversationInput,
} from "@/lib/db/conversations";
export async function recordConversationAction(input: ConversationInput) {
  const gate = await writeContext();
  if (!gate.ok) return gate;
  const result = await recordConversation(
    gate.context.org.id,
    gate.context.user.id,
    input,
  );
  if (result.ok) refresh();
  return result;
}
