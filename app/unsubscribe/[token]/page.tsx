import { redirect } from "next/navigation";
import Button from "@/components/_ui/button";
import { unscoped } from "@/lib/db/client";
import { hashToken } from "@/lib/db/invitations";
import { unsubscribeSequence } from "@/lib/db/sequences";
export default async function Unsubscribe({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  async function confirm() {
    "use server";
    if (/^[a-f0-9]{64}$/.test(token)) {
      const identity = await unscoped.unsubscribeIdentity(
        await hashToken(token),
      );
      if (identity) await unsubscribeSequence(identity.orgId, identity.id);
    }
    redirect("/unsubscribe/done");
  }
  return (
    <main className="mx-auto max-w-lg space-y-5 px-6 py-20">
      <h1 className="text-xl font-medium">Unsubscribe from email sequences</h1>
      <p className="text-subtle text-sm">
        Confirm to stop sequence emails from this workspace. Transactional
        account messages are separate.
      </p>
      <form action={confirm}>
        <Button type="submit" variant="primary">
          Unsubscribe
        </Button>
      </form>
    </main>
  );
}
