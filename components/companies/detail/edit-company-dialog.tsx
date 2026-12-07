"use client";

import { useState, useTransition, type FormEvent } from "react";
import Avatar from "@/components/_ui/avatar";
import Button from "@/components/_ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/_ui/dialog";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import FormSection from "@/components/companies/new-company/form-section";
import LogoUpload from "@/components/companies/new-company/logo-upload";
import { updateCompanyAction } from "@/app/actions/companies";
import { SEGMENTS, type Company } from "@/data/companies";
import type { Member } from "@/lib/db/org";

/**
 * Correcting an account.
 *
 * ## Why this is a separate dialog from New Company
 *
 * The create form asks for ten fields, six of which describe the *deals* it
 * opens on the company's behalf — pipeline value, how many deals to split it
 * across, a win probability, a stage. None of those are properties of the
 * company, and re-asking them on an edit would either do nothing or quietly
 * create a second batch of deals. What can actually change after creation is
 * the four fields below, which is what this shows.
 *
 * ## Unassigned needs a value
 *
 * Radix refuses to render a `SelectItem` whose value is the empty string,
 * because that is how it represents "nothing selected" internally. So
 * "Unassigned" carries a sentinel and is translated at the boundary.
 */

const UNASSIGNED = "unassigned";

type EditCompanyDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The row as the table has it; the dialog seeds its fields from this. */
  company: Company;
  members: Member[];
};

export default function EditCompanyDialog({
  open,
  onOpenChange,
  company,
  members,
}: EditCompanyDialogProps) {
  /*
   * Seeded once from the row, then owned by the form. The parent keys this
   * component on the company id, so opening a different account remounts it
   * with that account's values rather than keeping the last one's.
   */
  const [revision] = useState(company.revision ?? 0);
  const [name, setName] = useState(company.name);
  const [segment, setSegment] = useState<string>(
    company.segment ?? SEGMENTS[0],
  );
  const [ownerId, setOwnerId] = useState<string>(
    company.ownerId == null ? UNASSIGNED : String(company.ownerId),
  );
  const [logo, setLogo] = useState<string | null>(company.logo ?? null);

  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();

    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError("A company name is required.");
      return;
    }

    startTransition(async () => {
      const result = await updateCompanyAction({
        revision,
        companyId: Number(company.id),
        name: trimmed,
        segment,
        ownerId: ownerId === UNASSIGNED ? null : Number(ownerId),
        logo,
      });

      // The action re-validates all of this; the form's checks are a
      // courtesy, and its errors are the ones worth showing here.
      if (!result.ok) {
        setError(result.error);
        return;
      }

      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[560px]">
        <form onSubmit={handleSubmit} noValidate className="flex flex-col">
          <DialogHeader>
            <DialogTitle>Edit company</DialogTitle>
            <DialogDescription>
              Changes are recorded on the account&rsquo;s activity, so the
              history shows what changed and who changed it.
            </DialogDescription>
          </DialogHeader>

          <FormSection title="Company">
            <LogoUpload value={logo} companyName={name} onChange={setLogo} />

            <Field
              label="Company name"
              htmlFor="edit-company-name"
              required
              error={error ?? undefined}
            >
              <Input
                id="edit-company-name"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="Acme Inc."
                autoComplete="off"
                aria-invalid={error ? true : undefined}
                className="aria-invalid:border-danger"
                autoFocus
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Segment" htmlFor="edit-company-segment">
                <Select value={segment} onValueChange={setSegment}>
                  <SelectTrigger id="edit-company-segment">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SEGMENTS.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field label="Account owner" htmlFor="edit-company-owner">
                <Select value={ownerId} onValueChange={setOwnerId}>
                  <SelectTrigger id="edit-company-owner">
                    <SelectValue placeholder="Unassigned" />
                  </SelectTrigger>
                  <SelectContent>
                    {members.map((member) => (
                      <SelectItem key={member.id} value={String(member.id)}>
                        <span className="flex items-center gap-2">
                          {member.avatarUrl && (
                            <Avatar
                              src={member.avatarUrl}
                              alt=""
                              name={member.name}
                            />
                          )}
                          {member.name}
                        </span>
                      </SelectItem>
                    ))}
                    <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </FormSection>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
