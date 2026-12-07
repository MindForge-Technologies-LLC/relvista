import { selfHosted } from "@/lib/self-hosted";
import DetailSection from "@/components/companies/detail/detail-section";
import Button from "@/components/_ui/button";
import PageHeader from "@/components/_common/page-header";
import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { workspaceSettings } from "@/lib/db/workspace-settings";
import { withOrg } from "@/lib/db/client";
import {
  WorkspaceForm,
  TeamRename,
} from "@/components/settings/workspace-form";
export default async function SettingsPage() {
  const context = await requireContext();
  if (!context) return null;
  const [settings, billing, teams] = await Promise.all([
    workspaceSettings(context.org.id),
    billingFor(context.org.id),
    withOrg(
      context.org.id,
      async (tx) =>
        (
          await tx.query<{
            id: number;
            name: string;
            slug: string;
            revision: number;
          }>(
            "SELECT id::float8 AS id,name,slug,revision FROM teams WHERE deleted_at IS NULL ORDER BY name",
          )
        ).rows,
    ),
  ]);
  const canEdit =
    billing.writable && ["owner", "admin"].includes(context.org.role);
  return (
    <section className="min-h-0 flex-1 overflow-auto p-6">
      <div className="mx-auto max-w-4xl space-y-7">
        <PageHeader title={<>Workspace settings</>} />
        <nav className="flex flex-wrap gap-4 text-[13px]">
          <Button variant="secondary" size="sm" href="/settings/bulk">
            Bulk editing
          </Button>
          <Button variant="secondary" size="sm" href="/settings/automations">
            Automations
          </Button>
          <Button variant="secondary" size="sm" href="/settings/forms">
            Lead forms
          </Button>
          <Button variant="secondary" size="sm" href="/settings/fields">
            Custom fields
          </Button>
          <Button variant="secondary" size="sm" href="/settings/api">
            API & webhooks
          </Button>
          <Button variant="secondary" size="sm" href="/settings/integrations">
            Email & calendar
          </Button>
          <Button variant="secondary" size="sm" href="/settings/notifications">
            Notifications & delivery
          </Button>
          <Button variant="secondary" size="sm" href="/settings/data">
            Data and exports
          </Button>
          <Button variant="secondary" size="sm" href="/settings/pipelines">
            Pipelines and stages
          </Button>
          <Button variant="secondary" size="sm" href="/invite">
            Members, roles & invitations
          </Button>
          {!selfHosted() && (
            <Button variant="secondary" size="sm" href="/billing">
              Billing
            </Button>
          )}
          {["owner", "admin"].includes(context.org.role) && (
            <Button variant="secondary" size="sm" href="/settings/audit">
              Audit log
            </Button>
          )}
          <Button variant="secondary" size="sm" href="/tasks">
            Team work board
          </Button>
        </nav>
        <DetailSection title="Workspace preferences" className="px-0 pt-0">
          <WorkspaceForm
            key={settings.revision}
            settings={settings}
            canEdit={canEdit}
            timezones={Array.from(
              new Set([
                settings.timezone,
                "UTC",
                ...Intl.supportedValuesOf("timeZone"),
              ]),
            ).sort()}
          />
        </DetailSection>
        <h3 className="eyebrow-style text-soft">Teams</h3>
        {teams.map((team) => (
          <DetailSection
            key={team.id}
            title={team.name}
            className="px-0"
            action={
              <Button
                href={`/teams/${team.slug}`}
                variant="secondary"
                size="sm"
              >
                Manage team
              </Button>
            }
          >
            {canEdit && <TeamRename key={team.revision} team={team} />}
            <Link
              className="block text-sm underline"
              href={`/tasks?team=${team.id}`}
            >
              Tasks and sprints
            </Link>
          </DetailSection>
        ))}
        {!teams.length && (
          <p className="text-subtle text-sm">
            Create a team from the sidebar to begin team sprint planning.
          </p>
        )}
      </div>
    </section>
  );
}
