"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/_ui/button";
import { Input } from "@/components/_ui/input";
import { createTeamAction } from "@/app/actions/teams";
import PlusIcon from "@/public/assets/images/_common/plus.svg";

/**
 * Add a team, from the sidebar section it appears in.
 *
 * Deliberately the same shape as `NewPipeline`: both add a named row to the
 * list directly below, and two different interactions for one gesture is
 * how a sidebar stops feeling like one thing.
 *
 * Escape cancels, Enter submits. The button is only rendered for people who
 * may actually do it — and `createTeamAction` checks the same thing again,
 * because a hidden control is not a permission.
 */
export default function NewTeam() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  function close() {
    setOpen(false);
    setName("");
    setError(null);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Give it a name.");
      inputRef.current?.focus();
      return;
    }

    startTransition(async () => {
      const result = await createTeamAction(trimmed);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      close();
      // Straight to the team that was just made: it is empty, and the page
      // is where somebody is added to it.
      router.push(`/teams/${result.slug}`);
    });
  }

  if (!open) {
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="New team"
        onClick={() => {
          setOpen(true);
          // The input mounts on the next paint, so focusing has to wait.
          requestAnimationFrame(() => inputRef.current?.focus());
        }}
      >
        <PlusIcon aria-hidden className="size-3" />
      </Button>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mt-1 flex flex-col gap-1">
      <Input
        ref={inputRef}
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          if (error) setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
        }}
        onBlur={() => {
          if (!name.trim() && !pending) close();
        }}
        placeholder="Team name"
        aria-label="Team name"
        maxLength={80}
        disabled={pending}
        className="h-7 text-[12px]"
      />
      {error && (
        <p role="alert" className="text-danger px-1 text-[11px]">
          {error}
        </p>
      )}
    </form>
  );
}
