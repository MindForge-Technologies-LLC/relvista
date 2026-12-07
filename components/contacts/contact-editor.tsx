"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Checkbox } from "@/components/_ui/checkbox";
import Field from "@/components/_ui/field";
import Button from "@/components/_ui/button";
import { Input } from "@/components/_ui/input";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/_ui/dialog";
import {
  saveContactAction,
  archiveContactAction,
} from "@/app/actions/contact-management";
import type { ManagedContact, ContactInput } from "@/lib/db/contact-management";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
export default function ContactEditor({
  contact,
  companies,
}: {
  contact?: ManagedContact;
  companies: { id: number; name: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const prefix = useId();
  const [input, setInput] = useState<ContactInput>({
    name: contact?.name ?? "",
    email: contact?.email ?? "",
    phone: contact?.phone ?? "",
    title: contact?.title ?? "",
    companyId: contact?.companyId ?? null,
    isPrimary: contact?.isPrimary ?? false,
  });
  return (
    <div className="flex flex-wrap gap-2">
      {!contact?.archived && (
        <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
          {contact ? "Edit contact" : "New contact"}
        </Button>
      )}
      {contact && (
        <Button
          variant="secondary"
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              try {
                const r = await archiveContactAction(
                  contact.id,
                  contact.revision,
                  !contact.archived,
                );
                if (!r.ok) setError(r.error);
                else router.refresh();
              } catch {
                setError("Could not change this contact.");
              }
            })
          }
        >
          {contact.archived ? "Restore" : "Archive"}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      <Dialog open={open} onOpenChange={(v) => !pending && setOpen(v)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {contact ? "Edit contact" : "New contact"}
            </DialogTitle>
            <DialogDescription>
              Keep contact details and the account relationship current.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              start(async () => {
                try {
                  const r = await saveContactAction(
                    input,
                    contact
                      ? { id: contact.id, revision: contact.revision }
                      : undefined,
                  );
                  if (!r.ok) {
                    setError(r.error);
                    return;
                  }
                  setOpen(false);
                  router.push(`/contacts/${r.id}`);
                } catch {
                  setError("Request interrupted. Reload before retrying.");
                }
              });
            }}
          >
            <fieldset disabled={pending} className="space-y-3 px-6 py-5">
              {(["name", "email", "phone", "title"] as const).map((field) => (
                <Field
                  key={field}
                  required={field === "name"}
                  label={field.charAt(0).toUpperCase() + field.slice(1)}
                  htmlFor={`${prefix}-${field}`}
                >
                  <Input
                    id={`${prefix}-${field}`}
                    required={field === "name"}
                    type={field === "email" ? "email" : "text"}
                    maxLength={
                      field === "name"
                        ? 200
                        : field === "email"
                          ? 254
                          : field === "phone"
                            ? 60
                            : 120
                    }
                    value={input[field]}
                    onChange={(e) =>
                      setInput({ ...input, [field]: e.target.value })
                    }
                  />
                </Field>
              ))}
              <Field label="Account" htmlFor={`${prefix}-account`}>
                <Select
                  value={String(input.companyId ?? "none")}
                  onValueChange={(value) =>
                    setInput({
                      ...input,
                      companyId: value === "none" ? null : Number(value),
                      isPrimary: false,
                    })
                  }
                  disabled={pending}
                >
                  <SelectTrigger id={`${prefix}-account`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No account</SelectItem>
                    {contact?.companyId &&
                      !companies.some((c) => c.id === contact.companyId) && (
                        <SelectItem value={String(contact.companyId)}>
                          Archived account — choose another
                        </SelectItem>
                      )}
                    {companies.map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  disabled={pending || !input.companyId}
                  checked={input.isPrimary}
                  onCheckedChange={(checked) =>
                    setInput({ ...input, isPrimary: checked === true })
                  }
                />
                Primary contact (replaces this account’s current primary)
              </label>
            </fieldset>
            <DialogFooter>
              {error && (
                <p role="alert" className="text-danger mr-auto text-sm">
                  {error}
                </p>
              )}
              <DialogClose asChild>
                <Button
                  type="button"
                  variant="subtle"
                  size="sm"
                  disabled={pending}
                >
                  Cancel
                </Button>
              </DialogClose>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={pending}
              >
                {pending ? "Saving…" : "Save contact"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
