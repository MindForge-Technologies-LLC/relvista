"use client";

import { useState } from "react";
import type { Company } from "@/data/companies";
import { useCompaniesStore } from "@/stores/companies-store";

/**
 * Puts server-loaded companies into the client store.
 *
 * The store was built around a module-level fixture import, which is how the
 * prototype had data at all. Rather than rewrite every component that reads
 * it, the server passes rows down and this copies them across.
 *
 * ## Why it re-seeds
 *
 * It used to seed exactly once, through a ref that was never checked again.
 * That made every Server Action's `refresh()` a no-op here: creating a
 * company re-ran the page query, sent the new row down, and this component
 * ignored it — so the account appeared only after a full reload, and until
 * then the form looked like it had failed.
 *
 * `companies` is a fresh array on each *server* render and a stable one
 * across client re-renders, so comparing identity is exactly the question
 * "has the server sent new rows". Selection is cleared with them, because
 * the ids it holds describe the list that has just been replaced.
 *
 * ## During render, not in an effect
 *
 * An effect would paint the empty store first and the rows a frame later,
 * which is a visible flash of "No companies match the current filters" on
 * every load. Assigning during render is React's own pattern for adjusting
 * state when props change, and the store is external, so nothing else has
 * rendered against the old value yet.
 */
export default function HydrateCompanies({
  companies,
  openId,
}: {
  companies: Company[];
  /**
   * `?company=<id>`: open that account's detail panel on arrival. Favorites
   * and shared links need an address for an account, and the panel is
   * otherwise only reachable by clicking a row.
   */
  openId?: string;
}) {
  // Null until the first seed: a render-phase comparison has to start from a
  // value no prop can equal, or the first render sets nothing.
  const [seeded, setSeeded] = useState<Company[] | null>(null);

  if (seeded !== companies) {
    const first = seeded === null;
    setSeeded(companies);
    useCompaniesStore.setState({
      companies,
      selectedIds: [],
      ...(first && openId && /^\d+$/.test(openId)
        ? { detailId: openId, detailOpen: true, profileOpen: false }
        : {}),
    });
  }

  return null;
}
