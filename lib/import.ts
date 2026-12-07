import { parseCsv } from "@/lib/csv";

/**
 * Turning somebody else's CSV into accounts.
 *
 * Export has been in the toolbar since the prototype; import never existed,
 * and a CRM you cannot load your book of business into is one nobody moves
 * to. This module is the half of that job which is pure: match the columns,
 * read each row, and say exactly what will happen before anything is
 * written.
 *
 * ## Why it is shared rather than server-side
 *
 * The preview and the server have to agree. If the dialog decided a row was
 * fine and the action disagreed, the person would press Import on twelve
 * rows and be told nine landed, with no way to see which three or why. The
 * rules live here once and both sides call them — the action still re-reads
 * everything, because a preview is a courtesy and not a boundary.
 *
 * Nothing here touches the database or `server-only`, so the dialog can
 * import it.
 */

export const IMPORT_SEGMENTS = ["Enterprise", "Mid-Market", "SMB", "Strategic"];

/** One import should not be able to write a hundred thousand rows. */
export const MAX_IMPORT_ROWS = 500;

export type ImportField =
  | "name"
  | "segment"
  | "owner"
  | "openDeals"
  | "pipelineValue"
  | "winProbability"
  | "interactionDate"
  | "interactionLabel";

/**
 * What each column may be called.
 *
 * The first alias in every list is the heading this product's own export
 * writes, so exporting and re-importing is a round trip. The rest are what
 * Salesforce, HubSpot and Pipedrive call the same thing, because the file
 * someone is holding on their first day came out of one of those.
 */
const ALIASES: Record<ImportField, string[]> = {
  name: ["company", "companyname", "name", "account", "accountname"],
  segment: ["segmentstage", "segment", "tier", "type"],
  owner: ["accountowner", "owner", "owneremail", "assignedto", "accountmanager"],
  openDeals: ["opendeals", "deals", "opportunities"],
  pipelineValue: ["pipelinevalue", "pipeline", "value", "amount", "dealvalue"],
  winProbability: ["winprobability", "probability", "win", "likelihood"],
  interactionDate: ["lastinteractiondate", "lastcontacted", "lastactivitydate", "lastcontactdate"],
  interactionLabel: ["lastinteraction", "lastactivity", "note", "lastnote"],
};

export type ColumnMap = Partial<Record<ImportField, number>>;

/*
 * Headings are compared with their case, spaces and punctuation removed, so
 * "Win Probability (%)", "win_probability" and "WinProbability" are one
 * column. Exact match on the normalised form rather than a substring test,
 * or "Last Interaction Date" would also match the alias "lastinteraction"
 * and the date would land in the note.
 */
function normalise(heading: string) {
  return heading.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Headings to column indexes, for any set of fields.
 *
 * Generic because contacts and deals are imported the same way and only
 * their vocabularies differ — a second copy of this loop is a second place
 * for "first match wins" and "a column is claimed once" to stop being true.
 */
export function matchColumns<F extends string>(
  header: string[],
  aliases: Record<F, string[]>,
): Partial<Record<F, number>> {
  const map: Partial<Record<F, number>> = {};
  const normalised = header.map(normalise);

  for (const [field, names] of Object.entries(aliases) as [F, string[]][]) {
    for (const alias of names) {
      const index = normalised.indexOf(alias);
      // First match wins, and a column already claimed by an earlier field
      // is not claimed twice.
      if (index !== -1 && !Object.values(map).includes(index)) {
        map[field] = index;
        break;
      }
    }
  }

  return map;
}

export function mapColumns(header: string[]): ColumnMap {
  return matchColumns<ImportField>(header, ALIASES);
}

export type OwnerMatch =
  | { state: "none" }
  | { state: "matched"; id: number; name: string }
  | { state: "unknown"; label: string }
  | { state: "ambiguous"; label: string };

export type ImportRow = {
  /** The line in the file, counting the header as line 1. */
  line: number;
  name: string;
  segment: string | null;
  owner: OwnerMatch;
  openDeals: number;
  /** Whole currency units, as the file states them. */
  pipelineValue: number;
  winProbability: number;
  /** `YYYY-MM-DD`, or null. */
  interactionDate: string | null;
  interactionLabel: string | null;
  /** An account of this name is already in the workspace. */
  duplicate: boolean;
  /** Why this row cannot be written. Empty means it can. */
  problems: string[];
};

export type ImportMember = { id: number; name: string; email: string };

export type ImportReading = {
  columns: ColumnMap;
  /** Headings found in the file, for the "we read these columns" line. */
  header: string[];
  rows: ImportRow[];
  /** Set when the file has no column that could be a company name. */
  fatal: string | null;
};

/**
 * Matching the owner column to somebody in the workspace.
 *
 * Email first, because it is the only thing in a CSV that identifies a
 * person without ambiguity. A display name is tried after that and only
 * when exactly one member has it — two colleagues called Sam Lee is not a
 * reason to guess, and the account is better unassigned than assigned to
 * the wrong one.
 *
 * This is the same trap the companies filter fell into: it matched owners
 * on display name, which matched no row at all. Here a miss is reported
 * rather than silently dropping the account.
 */
function matchOwner(raw: string, members: ImportMember[]): OwnerMatch {
  const label = raw.trim();
  if (label.length === 0) return { state: "none" };

  const lower = label.toLowerCase();

  /*
   * "Unassigned" is what the export writes for an account with no owner,
   * the same way it writes "No activity" for one nobody has touched. Taken
   * literally it is a search for a colleague of that name, which fails and
   * reports a missing owner for a row that never had one.
   */
  if (lower === "unassigned") return { state: "none" };

  const byEmail = members.find((m) => m.email.toLowerCase() === lower);
  if (byEmail) return { state: "matched", id: byEmail.id, name: byEmail.name };

  const byName = members.filter((m) => m.name.toLowerCase() === lower);
  if (byName.length === 1) {
    return { state: "matched", id: byName[0]!.id, name: byName[0]!.name };
  }
  if (byName.length > 1) return { state: "ambiguous", label };

  return { state: "unknown", label };
}

/**
 * A money column, as people actually write it.
 *
 * "$312,000", "312000", "312,000.50" and "USD 312000" are all the same
 * number. Anything left after the currency symbols and separators are gone
 * either parses or the row says so.
 */
function readMoney(raw: string): number | null {
  const cleaned = raw.replace(/[^0-9.\-]/g, "");
  if (cleaned.length === 0) return 0;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function readCount(raw: string): number | null {
  const cleaned = raw.replace(/[^0-9.\-]/g, "");
  if (cleaned.length === 0) return 0;
  const value = Number(cleaned);
  return Number.isFinite(value) ? Math.floor(value) : null;
}

/**
 * A date, in the one format that cannot be read two ways.
 *
 * `03/04/2026` is the 3rd of April to most of the world and the 4th of
 * March in the United States, and a CSV carries nothing that says which.
 * Guessing silently moves somebody's last contact date by a month, so only
 * ISO-ordered dates are accepted and anything else is reported as a problem
 * the person can fix in their spreadsheet.
 */
function readDate(raw: string): { ok: true; value: string | null } | { ok: false } {
  const text = raw.trim();
  if (text.length === 0) return { ok: true, value: null };

  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(text);
  if (!match) return { ok: false };

  const [, y, m, d] = match;
  const iso = `${y}-${m!.padStart(2, "0")}-${d!.padStart(2, "0")}`;

  // Date.parse accepts 2026-02-31 and rolls it forward, so the round trip
  // back to a string is what actually rejects a day that does not exist.
  const parsed = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return { ok: false };
  if (parsed.toISOString().slice(0, 10) !== iso) return { ok: false };

  return { ok: true, value: iso };
}

export function readImport(
  text: string,
  options: { members: ImportMember[]; existingNames: string[] },
): ImportReading {
  const table = parseCsv(text);
  const header = table[0] ?? [];
  const columns = mapColumns(header);

  if (table.length === 0) {
    return { columns, header, rows: [], fatal: "That file is empty." };
  }
  if (columns.name === undefined) {
    return {
      columns,
      header,
      rows: [],
      fatal:
        "No company column. The first row has to name the columns, and one of them has to be the company — “Company”, “Name” or “Account”.",
    };
  }

  const taken = new Set(options.existingNames.map((name) => name.trim().toLowerCase()));
  // Two rows in the same file naming the same account is a duplicate too,
  // and only the first of them is an import.
  const seen = new Set<string>();

  const rows: ImportRow[] = [];

  for (let i = 1; i < table.length; i += 1) {
    const cells = table[i]!;
    const at = (field: ImportField) => {
      const index = columns[field];
      return index === undefined ? "" : (cells[index] ?? "").trim();
    };

    const problems: string[] = [];

    const name = at("name");
    if (name.length === 0) problems.push("No company name.");
    if (name.length > 200) problems.push("The name is over 200 characters.");

    const rawSegment = at("segment");
    /*
     * The export writes "Segment & Stage" as "Enterprise; Discovery" — the
     * segment and the stage names joined. Only the segment is a column on
     * `companies`, so the first part that is a real segment is taken and
     * the rest is ignored rather than refused.
     */
    const segment =
      rawSegment
        .split(";")
        .map((part) => part.trim())
        .find((part) =>
          IMPORT_SEGMENTS.some((s) => s.toLowerCase() === part.toLowerCase()),
        ) ?? null;
    const canonicalSegment = segment
      ? (IMPORT_SEGMENTS.find((s) => s.toLowerCase() === segment.toLowerCase()) ?? null)
      : null;

    const owner = matchOwner(at("owner"), options.members);

    const openDeals = readCount(at("openDeals"));
    if (openDeals === null) problems.push("Open deals is not a number.");
    else if (openDeals < 0 || openDeals > 100) problems.push("Open deals must be 0 to 100.");

    const pipelineValue = readMoney(at("pipelineValue"));
    if (pipelineValue === null) problems.push("Pipeline value is not a number.");
    else if (pipelineValue < 0 || pipelineValue > 1_000_000_000) {
      problems.push("Pipeline value is out of range.");
    }

    const winProbability = readCount(at("winProbability"));
    if (winProbability === null) problems.push("Win probability is not a number.");
    else if (winProbability < 0 || winProbability > 100) {
      problems.push("Win probability must be 0 to 100.");
    }

    const date = readDate(at("interactionDate"));
    if (!date.ok) problems.push("The date is not YYYY-MM-DD.");

    /*
     * "No activity" is what the export writes for an account nobody has
     * touched. Taken literally it would become a note whose subject is the
     * words "No activity", which is a record of nothing that then counts as
     * something.
     */
    const rawLabel = at("interactionLabel");
    const interactionLabel =
      rawLabel.length === 0 || rawLabel.toLowerCase() === "no activity"
        ? null
        : rawLabel.slice(0, 200);

    const key = name.trim().toLowerCase();
    const duplicate = key.length > 0 && (taken.has(key) || seen.has(key));
    if (key.length > 0) seen.add(key);

    rows.push({
      line: i + 1,
      name,
      segment: canonicalSegment,
      owner,
      openDeals: openDeals ?? 0,
      pipelineValue: pipelineValue ?? 0,
      winProbability: winProbability ?? 0,
      interactionDate: date.ok ? date.value : null,
      interactionLabel,
      duplicate,
      problems,
    });
  }

  return {
    columns,
    header,
    rows,
    fatal:
      rows.length > MAX_IMPORT_ROWS
        ? `That file has ${rows.length.toLocaleString("en-US")} rows. Import up to ${MAX_IMPORT_ROWS} at a time.`
        : null,
  };
}

/** The rows that will actually be written, given the duplicate setting. */
export function importable(rows: ImportRow[], skipDuplicates: boolean) {
  return rows.filter(
    (row) => row.problems.length === 0 && !(skipDuplicates && row.duplicate),
  );
}
