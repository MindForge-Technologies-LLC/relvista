import { create } from "zustand";
import { type Company } from "@/data/companies";

/*
 * Two members of this store are gone with the prototype they belonged to.
 *
 * `activeTab` was the three tabs before they became routes, and nothing has
 * read it since. `addCompany` pushed a row the client had made up into the
 * list; the dialog writes to Postgres and calls `refresh()` now, and
 * `HydrateCompanies` copies the row the server actually stored.
 *
 * The four filters went the same way, to the URL. They were held here and
 * applied in the browser, which meant a filtered table had no address and
 * narrowed only the 500 rows that had already been sent. The query takes
 * them now and `/companies?owner=3` is a link; keeping a second copy here
 * would be a second answer to what is on screen.
 *
 * What is left is per-screen UI state that no URL describes and no server
 * knows: which rows are ticked, which overlay is open. The pending state of
 * a filter navigation is deliberately *not* here either — it belongs to the
 * transition that caused it, in the component that owns both the menus and
 * the table.
 */

type CompaniesState = {
  companies: Company[];
  selectedIds: string[];
  detailId: string | null;
  detailOpen: boolean;
  profileUserId: number | null;
  profileOpen: boolean;
  newCompanyOpen: boolean;
  sidebarOpen: boolean;
  searchOpen: boolean;
  toggleSelected: (id: string) => void;
  setSelected: (ids: string[]) => void;
  openDetail: (id: string) => void;
  closeDetail: () => void;
  openProfile: (userId: number) => void;
  closeProfile: () => void;
  setNewCompanyOpen: (open: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
  setSearchOpen: (open: boolean) => void;
};

export const useCompaniesStore = create<CompaniesState>((set) => ({
  /*
   * Empty, not nineteen fixture companies.
   *
   * This used to be seeded with `COMPANIES` so the prototype had something to
   * render, and `HydrateCompanies` overwrote it on the companies route. Every
   * *other* route left it untouched — so ⌘K on the deals board searched LVMH
   * and Disney while the board behind it showed the real pipeline. Nothing in
   * the application invents rows now; a screen either has them or says so.
   */
  companies: [],
  selectedIds: [],
  detailId: null,
  detailOpen: false,
  profileUserId: null,
  profileOpen: false,
  newCompanyOpen: false,
  sidebarOpen: false,
  searchOpen: false,
  toggleSelected: (id) =>
    set((state) => ({
      selectedIds: state.selectedIds.includes(id)
        ? state.selectedIds.filter((selected) => selected !== id)
        : [...state.selectedIds, id],
    })),
  setSelected: (selectedIds) => set({ selectedIds }),
  openDetail: (detailId) =>
    set({ detailId, detailOpen: true, profileOpen: false }),
  closeDetail: () => set({ detailOpen: false }),
  openProfile: (profileUserId) =>
    set({ profileUserId, profileOpen: true, detailOpen: false }),
  closeProfile: () => set({ profileOpen: false }),
  setNewCompanyOpen: (newCompanyOpen) => set({ newCompanyOpen }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setSearchOpen: (searchOpen) => set({ searchOpen }),
}));
