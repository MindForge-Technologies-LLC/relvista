"use server";
import { planRefusal } from "@/lib/auth/plan";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import { withOrg } from "@/lib/db/client";
import { id } from "@/lib/validation";
import {
  createSequence,
  enrollSequence,
  type SequenceStep,
} from "@/lib/db/sequences";
export async function createSequenceAction(
  name: string,
  steps: SequenceStep[],
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("sequences");
  if (refused) return refused;
  const g = await writeContext(true);
  if (!g.ok) return g;
  const r = await createSequence(
    g.context.org.id,
    g.context.user.id,
    name,
    steps,
  );
  if (r.ok) refresh();
  return r;
}
export async function enrollSequenceAction(
  sequence: number,
  contact: number,
  evidence: string,
  consent: boolean,
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("sequences");
  if (refused) return refused;
  const g = await writeContext();
  if (!g.ok) return g;
  const r = await enrollSequence(
    g.context.org.id,
    g.context.user.id,
    sequence,
    contact,
    evidence,
    consent,
  );
  if (r.ok) refresh();
  return r;
}
export async function sequenceStateAction(sequence: number, paused: boolean) {
  const g = await writeContext(true);
  if (!g.ok) return g;
  if (!id(sequence) || typeof paused !== "boolean")
    return { ok: false, error: "Invalid sequence." };
  await withOrg(
    g.context.org.id,
    async (tx) => {
      await tx.query("UPDATE email_sequences SET paused=$2 WHERE id=$1", [
        sequence,
        paused,
      ]);
    },
    g.context.user.id,
  );
  refresh();
  return { ok: true };
}
export async function stopEnrollmentAction(
  enrollment: number,
  status: "stopped" | "replied",
) {
  const g = await writeContext();
  if (!g.ok) return g;
  if (!id(enrollment) || !["stopped", "replied"].includes(status))
    return { ok: false, error: "Invalid enrollment." };
  await withOrg(
    g.context.org.id,
    async (tx) => {
      await tx.query(
        "UPDATE sequence_enrollments SET status=$2 WHERE id=$1 AND status='active'",
        [enrollment, status],
      );
    },
    g.context.user.id,
  );
  refresh();
  return { ok: true };
}
