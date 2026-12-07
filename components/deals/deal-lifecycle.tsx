"use client";
import { useId, useState, useTransition } from "react";
import type { opportunityDetail } from "@/lib/db/opportunities";
import {
  lifecycleDealAction,
  stakeholderAction,
} from "@/app/actions/opportunities";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import { Textarea } from "@/components/_ui/control";
import FormChoice from "@/components/_common/form-choice";
export default function DealLifecycle({
  deal,
  teams,
  canEdit,
}: {
  deal: NonNullable<Awaited<ReturnType<typeof opportunityDetail>>>;
  teams: { id: number; name: string }[];
  canEdit: boolean;
}) {
  const [reason, setReason] = useState(deal.lostReason),
    [team, setTeam] = useState(String(teams[0]?.id ?? "none")),
    [contact, setContact] = useState(String(deal.contacts[0]?.id ?? "none")),
    [role, setRole] = useState("Decision maker"),
    [renewal, setRenewal] = useState(deal.renewalOn ?? ""),
    [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  const prefix = useId();
  function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    start(async () => {
      try {
        const r = await fn();
        setMessage(r.ok ? "Saved." : (r.error ?? "Could not save."));
      } catch {
        setMessage("Could not save. Reload and try again.");
      }
    });
  }
  return (
    <fieldset disabled={!canEdit || pending} className="space-y-5">
      <Button
        variant="secondary"
        size="sm"
        onClick={() =>
          run(() =>
            lifecycleDealAction(deal.id, deal.revision, {
              kind: deal.archived ? "restore" : "archive",
            }),
          )
        }
      >
        {deal.archived ? "Restore deal" : "Archive deal"}
      </Button>
      {deal.outcome === "lost" && (
        <div className="space-y-3">
          <Field label="Loss reason" htmlFor={`${prefix}-reason`}>
            <Textarea
              id={`${prefix}-reason`}
              value={reason}
              maxLength={2000}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              run(() =>
                lifecycleDealAction(deal.id, deal.revision, {
                  kind: "reason",
                  reason,
                }),
              )
            }
          >
            Save loss reason
          </Button>
        </div>
      )}
      {/*
        A contract that was won comes up again. The date is the only thing
        stored; the scheduler turns it into a dated task for the deal's owner
        thirty days out, and from there it is an ordinary commitment on the
        board and in the weekly review.
      */}
      {deal.outcome === "won" && !deal.archived && (
        <div className="space-y-3">
          <Field
            label="Renewal date"
            htmlFor={`${prefix}-renewal`}
            hint="A follow-up task is created for the deal's owner 30 days before. Clear the date to stop it."
          >
            <Input
              id={`${prefix}-renewal`}
              type="date"
              value={renewal}
              onChange={(e) => setRenewal(e.target.value)}
            />
          </Field>
          <Button
            size="sm"
            variant="secondary"
            disabled={renewal === (deal.renewalOn ?? "")}
            onClick={() =>
              run(() =>
                lifecycleDealAction(deal.id, deal.revision, {
                  kind: "renewal",
                  renewalOn: renewal || null,
                }),
              )
            }
          >
            {renewal ? "Save renewal date" : "Clear renewal date"}
          </Button>
        </div>
      )}
      {deal.outcome === "won" && !deal.handoffAt && !deal.archived && (
        <div className="space-y-3">
          <FormChoice
            label="Handoff team"
            disabled={!canEdit || pending}
            value={team}
            onChange={setTeam}
            options={teams.map((t) => ({ value: String(t.id), label: t.name }))}
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              run(() =>
                lifecycleDealAction(deal.id, deal.revision, {
                  kind: "handoff",
                  teamId: Number(team),
                }),
              )
            }
          >
            Create kickoff checklist
          </Button>
        </div>
      )}
      <h3 className="eyebrow-style">Buying team</h3>
      {deal.stakeholders.map((s) => (
        <div
          key={s.id}
          className="flex items-center justify-between gap-3 text-sm"
        >
          <span>
            {s.name} · {s.role}
          </span>
          <Button
            size="sm"
            variant="subtle"
            onClick={() =>
              run(() => stakeholderAction(deal.id, s.contactId, s.role, true))
            }
          >
            Remove
          </Button>
        </div>
      ))}
      {!deal.archived && (
        <div className="space-y-3">
          <FormChoice
            label="Contact"
            disabled={!canEdit || pending}
            value={contact}
            onChange={setContact}
            options={deal.contacts.map((c) => ({
              value: String(c.id),
              label: c.name,
            }))}
          />
          <Field label="Buying role" htmlFor={`${prefix}-role`}>
            <Input
              id={`${prefix}-role`}
              value={role}
              maxLength={100}
              onChange={(e) => setRole(e.target.value)}
            />
          </Field>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              run(() => stakeholderAction(deal.id, Number(contact), role))
            }
          >
            Save stakeholder
          </Button>
        </div>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </fieldset>
  );
}
