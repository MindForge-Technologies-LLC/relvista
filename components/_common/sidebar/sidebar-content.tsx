import { ScrollArea } from "@/components/_ui/scroll-area";
import SidebarNavItem from "./sidebar-nav-item";
import SidebarSection from "./sidebar-section";
import { NAV_FOOTER, NAV_SECTIONS } from "@/lib/navigation";
import type { NavCounts } from "@/lib/db/counts";
import type { PipelineSummary } from "@/lib/db/pipelines";
import type { TeamSummary } from "@/lib/db/teams";
import type { Billing } from "@/lib/db/billing";
import type { Favorite } from "@/lib/db/saved-views";
import NewPipeline from "./new-pipeline";
import NewTeam from "./new-team";
import Button from "@/components/_ui/button";
import WalletIcon from "@/public/assets/images/companies/sidebar/wallet.svg";
import Logo from "@/public/assets/images/_common/logo.svg";
import BuildingIcon from "@/public/assets/images/companies/sidebar/building.svg";
import ClipboardIcon from "@/public/assets/images/companies/sidebar/clipboard.svg";
import BarChartIcon from "@/public/assets/images/companies/sidebar/bar-chart.svg";
import ListIcon from "@/public/assets/images/companies/sidebar/list.svg";
import BookClosedIcon from "@/public/assets/images/companies/sidebar/book-closed.svg";
import UsersIcon from "@/public/assets/images/companies/sidebar/users.svg";
import AlertTriangleIcon from "@/public/assets/images/companies/sidebar/alert-triangle.svg";
import TargetIcon from "@/public/assets/images/companies/sidebar/target-05.svg";
import BarChartAltIcon from "@/public/assets/images/companies/sidebar/bar-chart-10.svg";
import DotYellow from "@/public/assets/images/companies/sidebar/dot-yellow.svg";
import DotPink from "@/public/assets/images/companies/sidebar/dot-pink.svg";
import DotPurple from "@/public/assets/images/companies/sidebar/dot-purple.svg";
import UserPlusIcon from "@/public/assets/images/companies/sidebar/user-plus.svg";
import MessageQuestionIcon from "@/public/assets/images/companies/sidebar/message-question.svg";
import CalendarIcon from "@/public/assets/images/_common/calendar.svg";

/**
 * Icons by destination.
 *
 * Keyed on href so this file and `lib/navigation.ts` cannot fall out of step:
 * a destination with no icon here is a build error rather than a blank space.
 */
const ICONS: Record<string, typeof BuildingIcon> = {
  "/leads": UserPlusIcon,
  "/review": TargetIcon,
  "/companies": BuildingIcon,
  "/tasks": ClipboardIcon,
  "/calendar": CalendarIcon,
  "/sprints": TargetIcon,
  "/settings": ListIcon,
  "/deals": ClipboardIcon,
  "/forecast": BarChartIcon,
  "/activities": ListIcon,
  "/sequences": ListIcon,
  "/contacts": BookClosedIcon,
  "/reports/at-risk": AlertTriangleIcon,
  "/reports/win-loss": BarChartAltIcon,
  "/reports/slipping": TargetIcon,
  "/reports/conversion": BarChartIcon,
  "/reports/saved": BarChartIcon,
  "/invite": UserPlusIcon,
  "/help": MessageQuestionIcon,
};

/* Favorites take the icon of the list they come from. */
const FAVORITE_ICONS: Record<Favorite["kind"], typeof BuildingIcon> = {
  company: BuildingIcon,
  contact: BookClosedIcon,
  deal: ClipboardIcon,
  task: ClipboardIcon,
  view: ListIcon,
};

/* The plan, in two words, for the block at the foot of the sidebar. */
const BILLING_TITLE: Record<Billing["state"], string> = {
  trialing: "Free trial",
  "trial-expired": "Trial ended",
  active: "Subscribed",
  "past-due": "Payment failed",
  canceled: "Subscription ended",
};

/* Cycled by position, so a fourth pipeline gets a colour rather than nothing. */
const PIPELINE_DOTS = [DotYellow, DotPink, DotPurple];

export default function SidebarContent({
  counts,
  pipelines,
  teams,
  billing,
  favorites = [],
  canManage,
}: {
  counts: NavCounts;
  pipelines: PipelineSummary[];
  teams: TeamSummary[];
  billing: Billing | null;
  favorites?: Favorite[];
  canManage: boolean;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-sidebar-border bg-sidebar-accent flex shrink-0 items-center gap-2 border-b p-3">
        <Logo aria-hidden className="size-8 shrink-0 overflow-visible" />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="lead-style block truncate font-medium tracking-[-0.01em]">
            Relvista
          </span>
          <span className="caption-style text-subtle block truncate">
            Company pipeline
          </span>
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <nav aria-label="Primary">
          {/*
            Personal shortcuts, from the Twenty comparison: pinned records
            and saved views, first because they are what this person chose
            to keep closest. Only rendered when there is at least one.
          */}
          {favorites.length > 0 && (
            <SidebarSection
              title="Favorites"
              className="border-sidebar-border border-b"
            >
              {favorites.map((f) => (
                <SidebarNavItem
                  key={`${f.kind}-${f.targetId}`}
                  icon={FAVORITE_ICONS[f.kind]}
                  label={f.label}
                  href={f.href}
                />
              ))}
            </SidebarSection>
          )}
          {NAV_SECTIONS.map((section, index) => (
            <SidebarSection
              key={section.title ?? index}
              title={section.title}
              className="border-sidebar-border border-b"
            >
              {section.items.map((item) => (
                <SidebarNavItem
                  key={item.href}
                  icon={ICONS[item.href]}
                  label={item.label}
                  href={item.href}
                  /*
                   * Counted from real rows, or absent. The badge beside
                   * Companies used to be `223 + companies.length`, and
                   * Contacts and Forecast were the literals 38 and 9.
                   */
                  count={item.count ? counts[item.count] : undefined}
                />
              ))}
            </SidebarSection>
          ))}

          {/*
            The organisation's actual pipelines. The sidebar used to list
            "North America", "EMEA Enterprise" and "APAC Expansion", none of
            which existed — every deal belonged to the one pipeline sign-up
            created.
          */}
          {/*
            The organisation's actual teams. The sidebar used to list
            "Strategic AEs", "Mid Market" and "SDR Team" as hardcoded links
            to a placeholder; these are rows somebody made. The count is
            people, which is what a team is.
          */}
          <SidebarSection
            title="Team"
            action={canManage ? <NewTeam /> : undefined}
          >
            {teams.map((team) => (
              <SidebarNavItem
                key={team.id}
                icon={UsersIcon}
                label={team.name}
                href={`/teams/${team.slug}`}
                count={team.members || undefined}
              />
            ))}
          </SidebarSection>

          <SidebarSection
            title="Pipelines"
            action={canManage ? <NewPipeline /> : undefined}
          >
            {pipelines.map((pipeline, index) => (
              <SidebarNavItem
                key={pipeline.id}
                icon={PIPELINE_DOTS[index % PIPELINE_DOTS.length]!}
                label={pipeline.name}
                href={`/pipelines/${pipeline.id}`}
                count={pipeline.deals || undefined}
              />
            ))}
          </SidebarSection>
        </nav>
      </ScrollArea>

      <SidebarSection className="border-sidebar-border shrink-0 border-t border-b">
        {NAV_FOOTER.map((item) => (
          <SidebarNavItem
            key={item.href}
            icon={ICONS[item.href]}
            label={item.label}
            href={item.href}
            tone="quiet"
          />
        ))}
      </SidebarSection>

      {/*
        What this workspace is on, rather than a fixed line that said "Free
        plan" whatever had been paid. The button goes somewhere real now.

        Hidden entirely when the state could not be read: a plan chip that
        guesses is worse than no chip, and the billing screen itself is
        still one click away through the nav.
      */}
      {billing && (
        <div className="border-sidebar-border bg-sidebar-accent flex shrink-0 items-center justify-between gap-2 border-b p-4">
          <div className="flex min-w-0 flex-col gap-2">
            <span className="lead-style block truncate font-medium tracking-[-0.01em]">
              {BILLING_TITLE[billing.state]}
            </span>
            <span className="caption-style text-subtle block truncate">
              {billing.state === "trialing"
                ? `${billing.trialDaysLeft} ${billing.trialDaysLeft === 1 ? "day" : "days"} left`
                : `${billing.seats} ${billing.seats === 1 ? "seat" : "seats"}`}
            </span>
          </div>
          <Button variant="muted" size="md" href="/billing">
            <WalletIcon aria-hidden className="size-3.5" />
            Billing
          </Button>
        </div>
      )}
    </div>
  );
}
