"use client";
import { useState, useTransition } from "react";
import Button from "@/components/_ui/button";
import ImportContactsDialog from "./import/import-contacts-dialog";
import { exportContactsAction } from "@/app/actions/contact-management";
import { downloadCsv } from "@/lib/csv";
export default function ContactTools({
  canEdit,
  params,
}: {
  canEdit: boolean;
  params: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="secondary"
        size="sm"
        disabled={!canEdit}
        onClick={() => setOpen(true)}
      >
        Import CSV
      </Button>
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError("");
            try {
              const r = await exportContactsAction(params);
              if (!r.ok) {
                setError(r.error);
                return;
              }
              downloadCsv("contacts.csv", [
                ["Name", "Email", "Phone", "Title", "Company", "Primary"],
                ...r.rows.map((c) => [
                  c.name,
                  c.email ?? "",
                  c.phone ?? "",
                  c.title ?? "",
                  c.companyName ?? "",
                  c.isPrimary ? "yes" : "no",
                ]),
              ]);
            } catch {
              setError("Could not export contacts.");
            }
          })
        }
      >
        Export matches
      </Button>
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      <ImportContactsDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}
