import ViewsControl from "@/components/_common/views-control";
import UrlFilters from "@/components/_common/url-filters";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import {
  taskBoard,
  workOptions,
  remindMyDueTasks,
} from "@/lib/db/work-management";
import { workFilters } from "@/lib/work";
import TasksBoard from "@/components/work/tasks-board";
import { companyChoices } from "@/lib/db/companies";
import { listMembers } from "@/lib/db/org";
export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireContext();
  if (!context) return null;
  const params = await searchParams;
  const filters = workFilters(params, context.user.id);
  const [board, options, billing, companies, members] = await Promise.all([
    taskBoard(context.org.id, filters),
    workOptions(context.org.id),
    billingFor(context.org.id),
    companyChoices(context.org.id),
    listMembers(context.org.id),
  ]);
  await remindMyDueTasks(context.org.id, context.user.id);
  return (
    <TasksBoard
      board={board}
      options={options}
      filters={filters}
      canEdit={context.org.role !== "viewer" && billing.writable}
      companies={companies}
      members={members}
      filterBar={
        <>
          <div className="px-4 pt-4">
            <ViewsControl path="/tasks" allLabel="All tasks" />
          </div>
          <UrlFilters
            className="border-border border-b px-4 py-4"
            search={{
              value: filters.q,
              label: "Search tasks",
              placeholder: "Search tasks",
            }}
            resultLabel={`Show ${board.total} tasks`}
            filters={[
              {
                name: "team",
                label: "Team",
                value: String(filters.team ?? "all"),
                defaultValue: "all",
                resetKeys: ["sprint"],
                options: [
                  { value: "all", label: "All teams" },
                  ...options.teams.map((t) => ({
                    value: String(t.id),
                    label: t.name,
                  })),
                ],
              },
              {
                name: "sprint",
                label: "Sprint",
                value:
                  filters.sprint === 0
                    ? "backlog"
                    : String(filters.sprint ?? "all"),
                defaultValue: "all",
                options: [
                  { value: "all", label: "All sprints" },
                  { value: "backlog", label: "Backlog" },
                  ...options.sprints
                    .filter(
                      (s) =>
                        !filters.team ||
                        s.teamId === filters.team ||
                        s.id === filters.sprint,
                    )
                    .map((s) => ({
                      value: String(s.id),
                      label: `${s.team}: ${s.name} (${s.status})`,
                    })),
                ],
              },
              {
                name: "assignee",
                label: "Assignee",
                value:
                  filters.assignee === context.user.id
                    ? "me"
                    : String(filters.assignee),
                defaultValue: "all",
                options: [
                  { value: "all", label: "Everyone" },
                  { value: "me", label: "Assigned to me" },
                  { value: "unassigned", label: "Unassigned" },
                  ...members
                    .filter((m) => m.id !== context.user.id)
                    .map((m) => ({ value: String(m.id), label: m.name })),
                ],
              },
              {
                name: "overdue",
                label: "Due date",
                value: String(filters.overdue),
                defaultValue: "false",
                options: [
                  { value: "false", label: "Any date" },
                  { value: "true", label: "Overdue" },
                ],
              },
              {
                name: "archived",
                label: "Show",
                value: String(filters.archived),
                defaultValue: "false",
                options: [
                  { value: "false", label: "Active tasks" },
                  { value: "true", label: "Archived tasks" },
                ],
              },
            ]}
          />
        </>
      }
    />
  );
}
