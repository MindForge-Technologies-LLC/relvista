import { notFound } from "next/navigation";
import { publicLeadForm } from "@/lib/db/lead-forms";
import { turnstileConfigured } from "@/lib/turnstile";
import PublicLeadForm from "@/components/forms/public-lead-form";
export const metadata = {
  title: "Enquiry form",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default async function LeadFormPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const form = await publicLeadForm(token);
  if (!form || !turnstileConfigured()) notFound();
  return (
    <main className="bg-background min-h-dvh px-4 py-12">
      <PublicLeadForm
        form={form}
        token={token}
        siteKey={process.env.TURNSTILE_SITE_KEY!}
      />
    </main>
  );
}
