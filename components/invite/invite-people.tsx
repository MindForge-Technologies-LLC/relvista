"use client";

import { useState, useTransition, type FormEvent } from "react";
import Avatar from "@/components/_ui/avatar";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import Tag from "@/components/_ui/tag";
import {
  createInvitationAction,
  revokeInvitationAction,
} from "@/app/actions/invitations";
import {
  changeMemberRoleAction,
  removeMemberAction,
} from "@/app/actions/members";
import { INVITABLE_ROLES, type Invitation } from "@/lib/invitations";
import type { Member } from "@/lib/db/org";
import { ago } from "@/lib/time";

/**
 * Who is in the workspace, and who has been asked.
 *
 * ## The link is shown once
 *
 * Only a hash of the token is stored, so after this render nothing can
 * reconstruct the URL. That is said plainly on screen rather than left for
 * somebody to discover by closing the panel — a secret you cannot look up
 * again is fine; a secret you did not know you had to copy is not.
 *
 * ## Why there is a link at all, rather than an email
 *
 * No mail provider is configured for this app, and inventing one silently
 * would mean invitations that appear to send and never arrive. A link the
 * inviter copies works today, through whatever channel they already use, and
 * the delivery can be added later without changing anything here.
 */

type InvitePeopleProps = {
  orgName: string;
  members: Member[];
  invitations: Invitation[];
  canInvite: boolean;
  /** So the row for the person reading cannot act on itself. */
  currentUserId: number;
  viewerRole: string;
};

const ALL_ROLES = ["owner", "admin", "member", "viewer"] as const;

/*
 * Revoked and expired are not the same colour. One is a decision somebody
 * made and the other is the clock running out, and the fix differs: reissue
 * versus nothing to do.
 */
const STATUS_TONE = {
  pending: "neutral",
  accepted: "green",
  revoked: "red",
  expired: "amber",
} as const satisfies Record<Invitation["status"], string>;

export default function InvitePeople({
  orgName,
  members,
  invitations,
  canInvite,
  currentUserId,
  viewerRole,
}: InvitePeopleProps) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>("member");
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; email: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function invite(event: FormEvent) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await createInvitationAction(email, role);

      if (!result.ok) {
        setError(result.error);
        return;
      }

      /*
       * The origin comes from the browser. The server could not know it:
       * this app answers on a workers.dev subdomain today and a custom
       * domain tomorrow, and a baked-in base URL is wrong on every preview
       * deployment in between.
       */
      setLink({
        url: `${window.location.origin}${result.path}`,
        email: result.invitation.email,
      });
      setCopied(false);
      setEmail("");
    });
  }

  function revoke(id: number) {
    setError(null);
    startTransition(async () => {
      const result = await revokeInvitationAction(id);
      if (!result.ok) setError(result.error);
    });
  }

  function changeRole(userId: number, next: string) {
    setError(null);
    startTransition(async () => {
      const result = await changeMemberRoleAction(userId, next);
      if (!result.ok) setError(result.error);
    });
  }

  function remove(userId: number, name: string) {
    setError(null);
    startTransition(async () => {
      const result = await removeMemberAction(userId);
      if (!result.ok) setError(result.error);
      else setMessage(`${name} no longer has access.`);
    });
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Clipboard access is refused in some browsers and every insecure
      // context. The input beside this is selectable, so there is always a
      // way; this only stops the button lying about having worked.
      setError("Could not copy — select the link and copy it manually.");
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto px-4 py-4">
      <div className="mx-auto flex max-w-[640px] flex-col gap-6">
        <header>
          <h2 className="caption-style font-medium">People in {orgName}</h2>
          <p className="text-subtle mt-1 text-[13px] leading-relaxed">
            {canInvite
              ? "Invite a colleague and they join this workspace with the role you pick."
              : "Only owners and admins can invite people."}
          </p>
        </header>

        <section className="border-border divide-border divide-y rounded-xl border">
          {members.map((member) => (
            <div key={member.id} className="flex items-center gap-3 p-3">
              <Avatar src={member.avatarUrl} alt="" name={member.name} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[13px] leading-tight font-medium">
                  {member.name}
                </span>
                <span className="text-subtle truncate text-[12px] leading-tight">
                  {member.email}
                </span>
              </span>
              {/*
                An owner may change anybody; an admin may change anybody
                except an owner; nobody may change themselves. Where a
                control would be refused it is not rendered as a disabled
                one — the action re-checks all three rules regardless.
              */}
              {canInvite &&
              member.id !== currentUserId &&
              !(viewerRole === "admin" && member.role === "owner") ? (
                <>
                  <Select
                    value={member.role}
                    onValueChange={(next) => changeRole(member.id, next)}
                  >
                    <SelectTrigger
                      className="ml-auto w-[112px]"
                      aria-label={`Role for ${member.name}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ALL_ROLES.filter(
                        // Promotion to owner hands over billing and
                        // deletion, so only an owner may offer it.
                        (option) => option !== "owner" || viewerRole === "owner",
                      ).map((option) => (
                        <SelectItem key={option} value={option} className="capitalize">
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => remove(member.id, member.name)}
                  >
                    Remove
                  </Button>
                </>
              ) : (
                <Tag tone="neutral" size="sm" className="ml-auto capitalize">
                  {member.role}
                </Tag>
              )}
            </div>
          ))}
        </section>

        <p role="status" aria-live="polite" className="caption-style text-subtle">
          {message}
        </p>

        {canInvite && (
          <form onSubmit={invite} noValidate className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto] sm:items-end">
              <Field label="Email address" htmlFor="invite-email" required>
                <Input
                  id="invite-email"
                  type="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="colleague@company.com"
                  autoComplete="off"
                />
              </Field>

              <Field label="Role" htmlFor="invite-role">
                <Select value={role} onValueChange={setRole}>
                  <SelectTrigger id="invite-role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {INVITABLE_ROLES.map((option) => (
                      <SelectItem key={option} value={option} className="capitalize">
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Button type="submit" variant="primary" disabled={pending}>
                {pending ? "Working…" : "Create invite"}
              </Button>
            </div>

            {error && (
              <p role="alert" className="text-danger text-[12px]">
                {error}
              </p>
            )}
          </form>
        )}

        {link && (
          <section className="border-border bg-card flex flex-col gap-2 rounded-xl border p-3">
            <h3 className="caption-style font-medium">
              Send this link to {link.email}
            </h3>
            <p className="text-subtle text-[12px] leading-relaxed">
              It is shown once. Only a hash of it is stored, so it cannot be
              looked up again — if it is lost, revoke the invitation and make a
              new one. It works for 14 days, and only for this address.
            </p>
            <div className="flex gap-2">
              <Input readOnly value={link.url} onFocus={(e) => e.target.select()} />
              <Button type="button" variant="secondary" onClick={() => copy(link.url)}>
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </section>
        )}

        {canInvite && invitations.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="caption-style text-faint font-medium">Invitations</h3>
            <div className="border-border divide-border divide-y rounded-xl border">
              {invitations.map((invitation) => (
                <div key={invitation.id} className="flex items-center gap-3 p-3">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[13px] leading-tight">
                      {invitation.email}
                    </span>
                    <span className="text-subtle truncate text-[12px] leading-tight">
                      {invitation.role} · invited {ago(invitation.createdAt)}
                      {invitation.invitedBy ? ` by ${invitation.invitedBy}` : ""}
                    </span>
                  </span>

                  <Tag
                    tone={STATUS_TONE[invitation.status]}
                    size="sm"
                    className="ml-auto capitalize"
                  >
                    {invitation.status}
                  </Tag>

                  {invitation.status === "pending" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      onClick={() => revoke(invitation.id)}
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
