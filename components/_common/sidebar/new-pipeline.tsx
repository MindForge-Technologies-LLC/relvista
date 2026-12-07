"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/_ui/button";
import { Input } from "@/components/_ui/input";
import { createPipelineAction } from "@/app/actions/pipelines";
import PlusIcon from "@/public/assets/images/_common/plus.svg";

/**
 * Add a pipeline, from the sidebar section it appears in.
 *
 * Inline rather than a dialog: the result is a row in the list directly
 * below, so sending somebody to a modal and back to see one new line is more
 * ceremony than the action deserves.
 *
 * Escape cancels, Enter submits. The button is only rendered for people who
 * may actually do it — and `createPipelineAction` checks the same thing
 * again, because a hidden control is not a permission.
 */
export default function NewPipeline() {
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
      const result = await createPipelineAction(trimmed);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      close();
      // Straight to the board that was just made: it is the thing the person
      // wanted, and it is empty, which is easier to understand on the board
      // than as a new line in a list.
      router.push(`/pipelines/${result.id}`);
    });
  }

  if (!open) {
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="New pipeline"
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
        placeholder="Pipeline name"
        aria-label="Pipeline name"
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
