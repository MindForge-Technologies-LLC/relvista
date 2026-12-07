"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Avatar from "@/components/_ui/avatar";
import Button from "@/components/_ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import {
  addTeamMemberAction,
  archiveTeamAction,
  removeTeamMemberAction,
} from "@/app/actions/teams";
import { formatMoney } from "@/lib/companies";
import type { Member } from "@/lib/db/org";
import type { TeamDetail } from "@/lib/db/teams";

/**
 * One team: who is on it, and what they are carrying.
 *
 * The figures are each person's own open pipeline, summed — so a team's
 * total is the sum of the rows beneath it and can be checked by eye, rather
 * than a separate aggregate that can disagree with the list it sits above.
 *
 * The controls only render for somebody who may use them, and the actions
 * behind them check the same thing again: a hidden button is not a
 * permission.
 */
function money(minor: number) {
  return `$${formatMoney(Math.round(minor / 100))}`;
}

export default function TeamView({
  team,
  members,
  canManage,
}: {
  team: TeamDetail;
  members: Member[];
  canManage: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState("");
  const [confirming, setConfirming] = useState(false);
  // Kept apart from `error`, which belongs to the member picker above: one
  // message appearing in two places reads as two things having gone wrong.
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const router = useRouter();

  // Only people who are not already on it, so the picker cannot offer a
  // no-op and the empty case can say something useful.
  const addable = useMemo(
    () =>
      members.filter((member) => !team.people.some((p) => p.id === member.id)),
    [members, team.people],
  );

  function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) setError(result.error ?? "That did not work.");
      else setPicked("");
    });
  }

  return (
    <section className="min-h-0 flex-1 overflow-auto px-6 py-8">
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <header>
          <h2 className="text-[18px] font-medium tracking-[-0.01em]">
            {team.name}
          </h2>
          <p className="text-subtle mt-2 text-[13px]">
            {team.members === 0
              ? "Nobody is on this team yet."
              : `${team.members} ${team.members === 1 ? "person" : "people"} · ${team.openDeals} open ${team.openDeals === 1 ? "deal" : "deals"} · ${money(team.pipelineMinor)} open pipeline`}
          </p>
          <nav className="mt-3 flex gap-4 text-sm underline">
            <Link href={`/tasks?team=${team.id}`}>Team tasks</Link>
            <Link href={`/sprints?team=${team.id}`}>Sprints and logs</Link>
            <Link href="/settings">Workspace settings</Link>
          </nav>
        </header>

        {canManage && (
          <div className="border-border flex flex-wrap items-center gap-2 rounded-lg border p-3">
            <Select
              value={picked}
              onValueChange={setPicked}
              disabled={addable.length === 0}
            >
              <SelectTrigger className="h-9 min-w-[220px] text-[13px]">
                <SelectValue
                  placeholder={
                    addable.length === 0
                      ? "Everyone is on this team"
                      : "Add someone…"
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {addable.map((member) => (
                  <SelectItem key={member.id} value={String(member.id)}>
                    {member.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="primary"
              size="sm"
              disabled={pending || picked === ""}
              onClick={() =>
                run(() => addTeamMemberAction(team.id, Number(picked)))
              }
            >
              Add
            </Button>
            {error && (
              <p role="alert" className="text-danger text-[12px]">
                {error}
              </p>
            )}
          </div>
        )}

        {team.people.length === 0 ? (
          <p className="border-border text-subtle rounded-lg border border-dashed px-6 py-12 text-center text-[13px]">
            A team is a group of the people already in this workspace. Adding
            somebody here does not change what they can see — scope is the
            workspace, and a team is for reporting on a group.
          </p>
        ) : (
          <ul className="border-border divide-border divide-y overflow-hidden rounded-lg border">
            {team.people.map((person) => (
              <li key={person.id} className="flex items-center gap-3 p-3">
                <Avatar
                  src={person.avatarUrl}
                  alt={person.name}
                  name={person.name}
                  className="size-8 shrink-0"
                />
                <span className="min-w-0 flex-1">
                  <span className="text-foreground block truncate text-[13px] font-medium">
                    {person.name}
                  </span>
                  <span className="text-subtle block truncate text-[12px]">
                    {person.email} · {person.role}
                  </span>
                </span>
                <span className="text-subtle shrink-0 text-right text-[12px] tabular-nums">
                  <span className="text-foreground block">
                    {money(person.pipelineMinor)}
                  </span>
                  {person.openDeals} open
                </span>
                {canManage && (
                  <Button
                    variant="subtle"
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      run(() => removeTeamMemberAction(team.id, person.id))
                    }
                  >
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {/*
          The server could archive a team from the day teams were built, and
          nothing in the interface ever asked it to: a team made by mistake
          stayed in the sidebar for good. Two steps rather than a dialog,
          because it is reversible in the sense that matters — nothing is
          deleted, and tasks and sprint history keep their team.
        */}
        {canManage && (
          <div className="border-border flex flex-wrap items-center gap-3 border-t pt-5">
            {confirming ? (
              <>
                <p className="text-subtle mr-auto text-[13px]">
                  Archive {team.name}? It leaves the sidebar and its name
                  becomes free to reuse. Tasks and sprint history stay.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pending}
                  onClick={() => setConfirming(false)}
                >
                  Keep team
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    setArchiveError(null);
                    startTransition(async () => {
                      const result = await archiveTeamAction(team.id);
                      if (result.ok) router.push("/settings");
                      else {
                        setConfirming(false);
                        setArchiveError(result.error ?? "That did not work.");
                      }
                    });
                  }}
                >
                  Archive team
                </Button>
              </>
            ) : (
              <>
                <p className="text-subtle mr-auto text-[13px]">
                  Finished with this team?
                </p>
                <Button
                  variant="subtle"
                  size="sm"
                  disabled={pending}
                  onClick={() => setConfirming(true)}
                >
                  Archive team…
                </Button>
              </>
            )}
            {archiveError && (
              <p role="alert" className="text-danger w-full text-[12px]">
                {archiveError}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
