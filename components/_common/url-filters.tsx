"use client";

import { useId, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import FilterMenu, { type FilterOption } from "./filter-menu";
import MobileFilterSheet from "./mobile-filter-sheet";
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
import { cn } from "@/lib/utils";

type UrlFilter = {
  name: string;
  label: string;
  value: string;
  defaultValue: string;
  options: FilterOption[];
  /** Dependent filters (a sprint belongs to a team) must reset together. */
  resetKeys?: string[];
};

/** URL navigation adapter for the exact menus and mobile sheet used by Companies. */
export default function UrlFilters({
  filters,
  search,
  resultLabel,
  className,
  resetKeys = [],
}: {
  filters: UrlFilter[];
  search?: { value: string; label: string; placeholder: string };
  resultLabel: string;
  className?: string;
  resetKeys?: string[];
}) {
  const prefix = useId();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const activeCount =
    filters.filter((f) => f.value !== f.defaultValue).length +
    (search?.value ? 1 : 0);

  function apply(changes: Record<string, string | null>) {
    // Preserve unrelated query parameters, but never keep pagination after filtering.
    const next = new URLSearchParams(params.toString());
    resetKeys.forEach((key) => next.delete(key));
    Object.entries(changes).forEach(([key, value]) => {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    });
    const query = next.toString();
    startTransition(() =>
      router.replace(`${pathname}${query ? `?${query}` : ""}`, {
        scroll: false,
      }),
    );
  }
  function change(filter: UrlFilter, value: string) {
    apply({
      ...Object.fromEntries((filter.resetKeys ?? []).map((key) => [key, null])),
      [filter.name]: value === filter.defaultValue ? null : value,
    });
  }
  function reset() {
    apply(
      Object.fromEntries(
        [...filters.map((f) => f.name), ...(search ? ["q"] : [])].map((key) => [
          key,
          null,
        ]),
      ),
    );
  }

  return (
    <div
      className={cn("flex shrink-0 flex-wrap items-center gap-2", className)}
      aria-busy={pending}
    >
      {search && (
        <form
          className="flex min-w-0 items-center gap-2"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            apply({
              q: String(new FormData(e.currentTarget).get("q") ?? "").trim(),
            });
          }}
        >
          <Input
            key={search.value}
            name="q"
            type="search"
            aria-label={search.label}
            placeholder={search.placeholder}
            defaultValue={search.value}
            maxLength={200}
            disabled={pending}
            className="w-48 sm:w-56"
          />
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            disabled={pending}
          >
            Search
          </Button>
        </form>
      )}
      <MobileFilterSheet
        className="sm:hidden"
        activeCount={activeCount}
        description="Filter the results"
        resultLabel={resultLabel}
        onReset={reset}
        resetDisabled={activeCount === 0}
        pending={pending}
      >
        {filters.map((filter) => (
          <Field
            key={filter.name}
            label={filter.label}
            htmlFor={`${prefix}-${filter.name}`}
          >
            <Select
              value={filter.value}
              disabled={pending}
              onValueChange={(value) => change(filter, value)}
            >
              <SelectTrigger id={`${prefix}-${filter.name}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {filter.options.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ))}
      </MobileFilterSheet>
      <div className="hidden min-w-0 flex-wrap items-center gap-2 sm:flex">
        {filters.map((filter) => (
          <FilterMenu
            key={filter.name}
            label={filter.label}
            value={filter.value}
            options={filter.options}
            onChange={(value) => change(filter, value)}
            disabled={pending}
          />
        ))}
        <Button
          variant="ghost"
          size="sm"
          disabled={pending || activeCount === 0}
          onClick={reset}
        >
          Reset
        </Button>
      </div>
      <span role="status" className="sr-only">
        {pending ? "Updating results…" : resultLabel}
      </span>
    </div>
  );
}
