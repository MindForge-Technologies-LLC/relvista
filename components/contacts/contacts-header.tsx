"use client";

import { useState } from "react";
import Button from "@/components/_ui/button";
import ImportContactsDialog from "./import/import-contacts-dialog";
import ImportIcon from "@/public/assets/images/companies/toolbar/import.svg";

/**
 * The contacts screen had no controls at all — the table rendered bare, and
 * the only way a person got into this product was one at a time from a
 * company. That is fine for the second contact and hopeless for the four
 * hundredth.
 *
 * The button renders only for somebody who may use it, and
 * `importContactsAction` checks the same thing again: a hidden control is
 * not a permission.
 */
export default function ContactsHeader({ canImport }: { canImport: boolean }) {
  const [open, setOpen] = useState(false);

  if (!canImport) return null;

  return (
    <div className="flex shrink-0 items-center justify-end gap-2 px-4 py-3">
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <ImportIcon aria-hidden className="size-3" />
        Import
      </Button>

      <ImportContactsDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}
