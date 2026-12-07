"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Button from "@/components/_ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/_ui/dropdown-menu";
import {
  OPTIONAL_COLUMNS,
  columnsParam,
  type TableColumnKey,
} from "./table-columns";

/**
 * Show or hide table columns. The choice is `cols` in the URL, so it is kept
 * by a saved view and by any link to the list.
 */
export default function ColumnsMenu({
  visible,
}: {
  visible: Set<TableColumnKey>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const hidden = OPTIONAL_COLUMNS.filter((c) => !visible.has(c.key)).length;

  function toggle(key: TableColumnKey, on: boolean) {
    const next = new Set(visible);
    if (on) next.add(key);
    else next.delete(key);
    const query = new URLSearchParams(params.toString());
    const cols = columnsParam(next);
    if (cols === null) query.delete("cols");
    else query.set("cols", cols);
    const qs = query.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label="Choose columns">
          Columns{hidden ? ` · ${hidden} hidden` : ""}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[200px]">
        <DropdownMenuLabel>Show columns</DropdownMenuLabel>
        {OPTIONAL_COLUMNS.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.key}
            checked={visible.has(c.key)}
            // Keep the menu open while toggling several columns.
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={(on) => toggle(c.key, on === true)}
          >
            {c.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
