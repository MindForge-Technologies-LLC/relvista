"use client";

import { useEffect, useId, useState, useTransition } from "react";
import Button from "@/components/_ui/button";
import { Checkbox } from "@/components/_ui/checkbox";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/_ui/dialog";
import {
  loadCompanyProfileAction,
  saveCompanyProfileAction,
  saveContactProfileAction,
} from "@/app/actions/profiles";
import { minorToDecimal, minorToDisplay } from "@/lib/money";
import type { CompanyProfile, ContactProfile } from "@/lib/db/profiles";

/**
 * Profile fields on an account or a person (migration 0056, from the Twenty
 * comparison). Shown as a short definition list with an Edit dialog, and
 * saved under the record's revision so a stale form cannot overwrite a newer
 * edit.
 */

type Kind = "company" | "contact";
type Values = Record<string, string | boolean>;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1 text-[13px]">
      <dt className="text-subtle">{label}</dt>
      <dd className="min-w-0 truncate text-right">{children}</dd>
    </div>
  );
}

function Linkedin({ url }: { url: string | null }) {
  return url ? (
    <a href={url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">
      {url.replace(/^https:\/\/(www\.)?linkedin\.com\//, "")}
    </a>
  ) : (
    <span className="text-subtle">—</span>
  );
}

export default function RecordProfile({
  kind,
  id,
  initial,
  canEdit,
}: {
  kind: Kind;
  id: number;
  /** Server-loaded for a contact page; the company panel loads its own. */
  initial?: CompanyProfile | ContactProfile | null;
  canEdit: boolean;
}) {
  const prefix = useId();
  const [profile, setProfile] = useState<CompanyProfile | ContactProfile | null>(initial ?? null);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Values>({});
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  useEffect(() => {
    if (kind !== "company") return;
    let active = true;
    loadCompanyProfileAction(id).then((r) => {
      if (active) setProfile(r.ok ? r.profile : null);
    });
    return () => {
      active = false;
    };
  }, [kind, id]);

  if (!profile) return null;
  const company = kind === "company" ? (profile as CompanyProfile) : null;

  function edit() {
    setError("");
    setValues(
      company
        ? {
            employees: company.employees === null ? "" : String(company.employees),
            linkedinUrl: company.linkedinUrl ?? "",
            city: company.city ?? "",
            country: company.country ?? "",
            annualRevenue: company.annualRevenueMinor ? minorToDecimal(company.annualRevenueMinor) : "",
            idealCustomer: company.idealCustomer,
          }
        : { linkedinUrl: profile!.linkedinUrl ?? "", city: profile!.city ?? "" },
    );
    setOpen(true);
  }

  const text = (name: string, label: string, props: Record<string, unknown> = {}) => (
    <Field label={label} htmlFor={`${prefix}-${name}`}>
      <Input
        id={`${prefix}-${name}`}
        value={String(values[name] ?? "")}
        onChange={(e) => setValues({ ...values, [name]: e.target.value })}
        {...props}
      />
    </Field>
  );

  return (
    <div>
      <dl className="divide-border divide-y">
        {company && (
          <>
            <Row label="Employees">{company.employees?.toLocaleString("en-US") ?? <span className="text-subtle">—</span>}</Row>
            <Row label="Annual revenue">
              {company.annualRevenueMinor ? `$${minorToDisplay(company.annualRevenueMinor)}` : <span className="text-subtle">—</span>}
            </Row>
            <Row label="Location">
              {[company.city, company.country].filter(Boolean).join(", ") || <span className="text-subtle">—</span>}
            </Row>
            <Row label="Ideal customer">{company.idealCustomer ? "Yes" : "No"}</Row>
          </>
        )}
        {!company && <Row label="City">{profile.city ?? <span className="text-subtle">—</span>}</Row>}
        <Row label="LinkedIn">
          <Linkedin url={profile.linkedinUrl} />
        </Row>
      </dl>
      {canEdit && (
        <Button variant="secondary" size="sm" className="mt-2" onClick={edit}>
          Edit profile
        </Button>
      )}
      <Dialog open={open} onOpenChange={(v) => !pending && setOpen(v)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{company ? "Account profile" : "Contact profile"}</DialogTitle>
            <DialogDescription>Leave a field blank to clear it.</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              start(async () => {
                try {
                  const save = company ? saveCompanyProfileAction : saveContactProfileAction;
                  const r = await save(id, profile!.revision, values);
                  if (!r.ok) return setError(r.error);
                  if (kind === "company") {
                    const fresh = await loadCompanyProfileAction(id);
                    if (fresh.ok) setProfile(fresh.profile);
                  }
                  setOpen(false);
                } catch {
                  setError("Request interrupted. Reload before retrying.");
                }
              });
            }}
          >
            <fieldset disabled={pending} className="space-y-3 px-6 py-5">
              {company && text("employees", "Employees", { inputMode: "numeric", placeholder: "e.g. 45" })}
              {company && text("annualRevenue", "Annual revenue (USD)", { inputMode: "decimal", placeholder: "e.g. 2500000" })}
              {text("city", "City", { maxLength: 100 })}
              {company && text("country", "Country", { maxLength: 100 })}
              {text("linkedinUrl", "LinkedIn", { placeholder: "linkedin.com/company/…", maxLength: 300 })}
              {company && (
                <label className="flex items-center gap-2 text-[13px]">
                  <Checkbox
                    checked={values.idealCustomer === true}
                    onCheckedChange={(c) => setValues({ ...values, idealCustomer: c === true })}
                  />
                  Matches our ideal customer profile
                </label>
              )}
            </fieldset>
            <DialogFooter>
              {error && (
                <p role="alert" className="text-danger mr-auto text-sm">
                  {error}
                </p>
              )}
              <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={pending}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
