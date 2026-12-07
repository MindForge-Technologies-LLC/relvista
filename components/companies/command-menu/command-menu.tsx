"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  Kbd,
} from "@/components/_ui/command";
import {
  CommandCompanyRow,
  CommandContactRow,
  CommandDealRow,
  CommandTableHeader,
} from "./command-table";
import { searchAction } from "@/app/actions/search";
import type { SearchResults } from "@/lib/db/search";
import { useCompaniesStore } from "@/stores/companies-store";
import PlusIcon from "@/public/assets/images/_common/plus.svg";

/**
 * ⌘K.
 *
 * ## What it used to search
 *
 * `useCompaniesStore(state => state.companies)` — the array the companies
 * screen had hydrated — filtered in the browser by cmdk. Three consequences.
 * It could only find companies the current screen had already loaded, so
 * company 501 of 600 did not exist as far as the shortcut was concerned.
 * Contacts and deals were not searchable at all. And on every route other
 * than the companies list that store still held the nineteen fixture
 * companies, so ⌘K on the deals board searched LVMH and Disney while the
 * board behind it showed the real pipeline.
 *
 * It queries Postgres now, across companies, contacts and deals.
 *
 * ## Debounced, and `shouldFilter={false}`
 *
 * The server has already decided what matches, so cmdk must not filter the
 * results again — with it on, a server row whose match was in a column the
 * row does not render (a contact found by email, a company found by its
 * owner's name) would be filtered straight back out.
 *
 * The input is uncontrolled by the results: typing stays instant and the
 * list catches up, rather than the field waiting on a round trip per key.
 */

const DEBOUNCE_MS = 180;

const EMPTY: SearchResults = {
  companies: [],
  contacts: [],
  deals: [],
  records: [],
};

export default function CommandMenu() {
  const open = useCompaniesStore((state) => state.searchOpen);
  const setOpen = useCompaniesStore((state) => state.setSearchOpen);
  const openDetail = useCompaniesStore((state) => state.openDetail);
  const setNewCompanyOpen = useCompaniesStore(
    (state) => state.setNewCompanyOpen,
  );

  const router = useRouter();
  const pathname = usePathname();

  const [query, setQuery] = useState("");
  /*
   * The results carry the query they answer, so "still searching" is derived
   * rather than a second piece of state — and the previous results stay on
   * screen while the next ones are in flight instead of the list emptying on
   * every keystroke. `null` is "nothing fetched yet", which is a different
   * thing from a search that found nothing.
   */
  const [found, setFound] = useState<{
    query: string | null;
    results: SearchResults;
  }>({ query: null, results: EMPTY });
  const actionRan = useRef(false);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "k") return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
        return;
      }
      event.preventDefault();
      const { searchOpen, setSearchOpen } = useCompaniesStore.getState();
      setSearchOpen(!searchOpen);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;

    /*
     * `active` rather than cancelling the request.
     *
     * Server Actions dispatch one at a time per client, so a fast typist
     * queues them and they resolve in order — but the *last* one to resolve
     * is the one whose results must win, and a slow first query would
     * otherwise overwrite a fast later one. The flag drops anything that
     * belongs to a query the box has already moved past.
     */
    let active = true;

    const timer = setTimeout(() => {
      searchAction(query).then((results) => {
        if (!active) return;
        setFound({ query, results });
      });
    }, DEBOUNCE_MS);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, query]);

  function run(action: () => void) {
    actionRan.current = true;
    setOpen(false);
    action();
  }

  /*
   * The company detail panel and the "New Company" dialog both live on the
   * companies screen, and this menu opens from every route — so choosing
   * something has to be able to take you there. The store is set first so
   * the panel is already open by the time that screen renders.
   */
  function openCompany(id: number) {
    openDetail(String(id));
    if (pathname !== "/companies") router.push("/companies");
  }

  function newCompany() {
    setNewCompanyOpen(true);
    if (pathname !== "/companies") router.push("/companies");
  }

  const { companies, contacts, deals, records } = found.results;
  const searching = found.query !== query;
  const nothing =
    companies.length === 0 &&
    contacts.length === 0 &&
    deals.length === 0 &&
    records.length === 0;

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Search"
      description="Search companies, contacts and deals"
      className="max-w-[960px]"
      onCloseAutoFocus={(event) => {
        if (actionRan.current) event.preventDefault();
        actionRan.current = false;
        setQuery("");
      }}
    >
      <Command shouldFilter={false}>
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Search companies, contacts, deals…"
          trailing={<Kbd>Esc</Kbd>}
        />
        {companies.length > 0 && <CommandTableHeader />}
        <CommandList>
          {nothing && (
            <CommandEmpty>
              {searching
                ? "Searching…"
                : query
                  ? `No results for “${query}”`
                  : "Nothing here yet — add a company to get started."}
            </CommandEmpty>
          )}

          {companies.length > 0 && (
            <CommandGroup heading={query ? "Companies" : "Largest accounts"}>
              {companies.map((company) => (
                <CommandCompanyRow
                  key={company.id}
                  company={company}
                  onSelect={() => run(() => openCompany(company.id))}
                />
              ))}
            </CommandGroup>
          )}

          {contacts.length > 0 && (
            <CommandGroup heading="Contacts">
              {contacts.map((contact) => (
                <CommandContactRow
                  key={contact.id}
                  contact={contact}
                  onSelect={() =>
                    run(() => {
                      // A contact with no account has nowhere to go, so
                      // selecting it just closes the menu.
                      router.push(`/contacts/${contact.id}`);
                    })
                  }
                />
              ))}
            </CommandGroup>
          )}

          {deals.length > 0 && (
            <CommandGroup heading="Deals">
              {deals.map((deal) => (
                <CommandDealRow
                  key={deal.id}
                  deal={deal}
                  onSelect={() => run(() => router.push(`/deals/${deal.id}`))}
                />
              ))}
            </CommandGroup>
          )}

          {records.length > 0 && (
            <CommandGroup heading="Tasks, notes and leads">
              {records.map((r) => (
                <CommandItem
                  key={`${r.kind}-${r.id}`}
                  value={`${r.kind}-${r.id}`}
                  onSelect={() => run(() => router.push(r.href))}
                >
                  {r.kind} · {r.label}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandSeparator />
          <CommandGroup heading="Actions">
            <CommandItem value="new-company" onSelect={() => run(newCompany)}>
              <span className="bg-muted flex size-6 shrink-0 items-center justify-center rounded-md shadow-[0px_0px_0px_1px_var(--border)]">
                <PlusIcon aria-hidden className="text-soft size-3" />
              </span>
              New Company
            </CommandItem>
          </CommandGroup>
        </CommandList>
        <CommandFooter>
          <span className="flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            Navigate
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>↵</Kbd>
            Open
          </span>
        </CommandFooter>
      </Command>
    </CommandDialog>
  );
}
