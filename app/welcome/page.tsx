import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentDbUser, requireContext } from "@/lib/auth/context";
import { sampleDataState } from "@/lib/db/sample-data";
import WelcomeFlow from "@/components/onboarding/welcome-flow";

export const metadata: Metadata = {
  title: "Welcome",
  robots: { index: false, follow: false },
};

/**
 * The first-run flow, full screen, outside the signed-in shell.
 *
 * Outside `(app)` on purpose: that layout sends anybody who has not finished
 * onboarding here, and a page inside it would redirect to itself. It is also
 * a different moment — no sidebar, no counts, one question at a time.
 *
 * A new sign-up reaches it in two hops: Clerk sends them to /companies, the
 * `(app)` layout creates their first workspace and, seeing no
 * `onboarding.completedAt`, redirects here. So a context always exists by
 * the time this renders; if it does not, the layout is the place that knows
 * how to make one.
 */
export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<{ again?: string }>;
}) {
  const [context, user, { again }] = await Promise.all([
    requireContext(),
    currentDbUser(),
    searchParams,
  ]);
  if (!user) redirect("/sign-in");
  if (!context) redirect("/companies");
  // Only the workspace's creator (owner) is onboarded; see (app)/layout.tsx.
  if (context.org.role !== "owner") redirect("/companies");
  if (user.onboarding.completedAt && again === undefined) redirect("/companies");

  const canManage = true;
  const sample = canManage ? await sampleDataState(context.org.id).catch(() => null) : null;

  return (
    <WelcomeFlow
      firstName={user.name.split(" ")[0] || "there"}
      workspaceName={context.org.name}
      canManage={canManage}
      workspaceEmpty={Boolean(sample?.empty)}
      initialGoal={user.onboarding.goal}
      initialRole={user.onboarding.role}
    />
  );
}
