"use server";

import { requireContext } from "@/lib/auth/context";
import { searchAll, type SearchResults } from "@/lib/db/search";

/**
 * The command menu's search.
 *
 * ## This is a public endpoint, and it reads across three tables
 *
 * Which makes the scope the whole point. The organisation comes from the
 * session; the only thing the caller supplies is a string. There is no id to
 * tamper with and no table name to choose, so the worst a crafted POST can do
 * is search its own workspace, which is what the menu does anyway.
 *
 * ## Empty results rather than an error
 *
 * A search box that throws is a search box that flashes a red banner while
 * somebody is still typing. A signed-out caller and a term that matches
 * nothing both get three empty arrays; the page itself is what redirects
 * somebody who is not signed in.
 */

const EMPTY: SearchResults = {
  companies: [],
  contacts: [],
  deals: [],
  records: [],
};

export async function searchAction(query: string): Promise<SearchResults> {
  const context = await requireContext();
  if (!context) return EMPTY;

  return searchAll(context.org.id, String(query ?? ""));
}
