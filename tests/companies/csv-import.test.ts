import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "@/lib/csv";
import {
  MAX_IMPORT_ROWS,
  importable,
  mapColumns,
  readImport,
  type ImportMember,
} from "@/lib/import";

/**
 * Reading somebody else's CSV.
 *
 * The parser and the row reader are the whole of the import that can be
 * tested without a database, and they are where the damage would be silent:
 * a mis-split quoted field writes a company called `Acme` and another called
 * ` Inc`, and nothing in the product ever says so.
 *
 * The round-trip case at the bottom is the one that matters most. Export has
 * been in the toolbar since the prototype, so the first file most people
 * import is one this product wrote.
 */

const MEMBERS: ImportMember[] = [
  { id: 1, name: "Sam Lee", email: "sam@acme.test" },
  { id: 2, name: "Dana Whitfield", email: "dana@acme.test" },
  // Two people with one name, which is why a name is not an identifier.
  { id: 3, name: "Sam Lee", email: "sam.lee@acme.test" },
];

const read = (text: string, names: string[] = []) =>
  readImport(text, { members: MEMBERS, existingNames: names });

describe("parseCsv", () => {
  it("keeps a comma inside a quoted field", () => {
    expect(parseCsv('a,b\n"Acme, Inc",Enterprise')).toEqual([
      ["a", "b"],
      ["Acme, Inc", "Enterprise"],
    ]);
  });

  it("keeps a newline inside a quoted field", () => {
    expect(parseCsv('a\n"one\ntwo"')).toEqual([["a"], ["one\ntwo"]]);
  });

  it("reads a doubled quote as one quote", () => {
    expect(parseCsv('a\n"She said ""hi"""')).toEqual([["a"], ['She said "hi"']]);
  });

  it("treats CRLF, LF and CR as one line ending each", () => {
    expect(parseCsv("a,b\r\n1,2\n3,4\r5,6")).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
      ["5", "6"],
    ]);
  });

  it("drops the byte order mark Excel writes", () => {
    // Without this the first heading is "﻿Company" and matches nothing.
    const [header] = parseCsv("﻿Company,Segment\nAcme,SMB");
    expect(header).toEqual(["Company", "Segment"]);
  });

  it("ignores a trailing newline and blank lines", () => {
    expect(parseCsv("a\n1\n\n2\n")).toEqual([["a"], ["1"], ["2"]]);
  });

  it("undoes the formula-injection guard, and only that", () => {
    /*
     * `escapeCell` prefixes an apostrophe to a value starting with = + - @
     * so a spreadsheet will not execute it. Without the inverse, exporting
     * and re-importing turns -5 into '-5 and does it again every round.
     */
    expect(parseCsv("a\n'-5")).toEqual([["a"], ["-5"]]);
    expect(parseCsv("a\n'=SUM(A1)")).toEqual([["a"], ["=SUM(A1)"]]);
    // A company genuinely starting with an apostrophe keeps it.
    expect(parseCsv("a\n'Round the Clock")).toEqual([["a"], ["'Round the Clock"]]);
  });
});

describe("mapColumns", () => {
  it("reads this product's own export headings", () => {
    const map = mapColumns([
      "Company",
      "Segment & Stage",
      "Account Owner",
      "Open Deals",
      "Pipeline Value",
      "Win Probability (%)",
      "Last Interaction Date",
      "Last Interaction",
    ]);

    expect(map).toEqual({
      name: 0,
      segment: 1,
      owner: 2,
      openDeals: 3,
      pipelineValue: 4,
      winProbability: 5,
      interactionDate: 6,
      interactionLabel: 7,
    });
  });

  it("does not let the date column be claimed as the note", () => {
    // "Last Interaction Date" normalises to a string that contains the
    // alias "lastinteraction", so a substring test would put the date in
    // the note and leave the note unread.
    const map = mapColumns(["Company", "Last Interaction Date"]);
    expect(map.interactionDate).toBe(1);
    expect(map.interactionLabel).toBeUndefined();
  });

  it("ignores case, spaces and punctuation", () => {
    const map = mapColumns(["account_name", "WIN PROBABILITY", "Deal Value"]);
    expect(map).toEqual({ name: 0, winProbability: 1, pipelineValue: 2 });
  });

  it("finds nothing in a file with no recognisable headings", () => {
    expect(mapColumns(["col1", "col2"])).toEqual({});
  });
});

describe("readImport", () => {
  it("refuses a file with no company column", () => {
    const result = read("Segment,Owner\nSMB,sam@acme.test");
    expect(result.fatal).toMatch(/No company column/);
    expect(result.rows).toEqual([]);
  });

  it("refuses a file past the row cap", () => {
    const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `Acme ${i}`);
    const result = read(["Company", ...rows].join("\n"));
    expect(result.fatal).toMatch(/Import up to 500 at a time/);
  });

  it("reports a row with no name rather than importing a blank account", () => {
    const [row] = read("Company,Segment\n,SMB").rows;
    expect(row!.problems).toContain("No company name.");
    expect(importable([row!], true)).toEqual([]);
  });

  it("takes the segment out of the export's combined column", () => {
    // Export writes "Segment & Stage" as the segment and the stage names
    // joined; only the segment is a column on `companies`.
    const [row] = read("Company,Segment & Stage\nAcme,Enterprise; Discovery; Demo").rows;
    expect(row!.segment).toBe("Enterprise");
  });

  it("ignores a segment the product does not have", () => {
    const [row] = read("Company,Segment\nAcme,Platinum").rows;
    expect(row!.segment).toBeNull();
    // Not a problem: an unknown segment is a field this product does not
    // model, not a reason to refuse somebody's account.
    expect(row!.problems).toEqual([]);
  });

  it("matches an owner by email", () => {
    const [row] = read("Company,Account Owner\nAcme,DANA@acme.test").rows;
    expect(row!.owner).toEqual({ state: "matched", id: 2, name: "Dana Whitfield" });
  });

  it("matches an owner by name only when it is unambiguous", () => {
    const [unique] = read("Company,Owner\nAcme,Dana Whitfield").rows;
    expect(unique!.owner).toEqual({ state: "matched", id: 2, name: "Dana Whitfield" });

    // Two members are called Sam Lee. Guessing would file the account with
    // the wrong person and say nothing.
    const [shared] = read("Company,Owner\nAcme,Sam Lee").rows;
    expect(shared!.owner).toEqual({ state: "ambiguous", label: "Sam Lee" });
  });

  it("reports an owner who is not in the workspace", () => {
    const [row] = read("Company,Owner\nAcme,nobody@example.test").rows;
    expect(row!.owner).toEqual({ state: "unknown", label: "nobody@example.test" });
    // Still importable — unassigned is a real state, and losing the account
    // over a stale owner column helps nobody.
    expect(row!.problems).toEqual([]);
    expect(importable([row!], true)).toHaveLength(1);
  });

  it("reads money however it is written", () => {
    const rows = read(
      ["Company,Pipeline Value", 'Acme,"$312,000"', "Beta,312000", 'Gamma,"USD 1,250.50"'].join("\n"),
    ).rows;
    expect(rows.map((row) => row.pipelineValue)).toEqual([312000, 312000, 1250.5]);
  });

  it("takes only ISO-ordered dates", () => {
    const rows = read(
      ["Company,Last Interaction Date", "Acme,2026-04-03", "Beta,03/04/2026", "Gamma,2026-02-31"].join("\n"),
    ).rows;

    expect(rows[0]!.interactionDate).toBe("2026-04-03");
    // 03/04/2026 is two different days depending on where you are, and the
    // file does not say which. Guessing moves a contact date by a month.
    expect(rows[1]!.problems).toContain("The date is not YYYY-MM-DD.");
    // Date.parse would roll this forward to 3 March rather than reject it.
    expect(rows[2]!.problems).toContain("The date is not YYYY-MM-DD.");
  });

  it("does not turn the export's “No activity” into a note", () => {
    const [row] = read("Company,Last Interaction\nAcme,No activity").rows;
    expect(row!.interactionLabel).toBeNull();
  });

  it("flags a name the workspace already has", () => {
    const [row] = read("Company\nAcme", ["acme"]).rows;
    expect(row!.duplicate).toBe(true);
    expect(importable([row!], true)).toEqual([]);
    expect(importable([row!], false)).toHaveLength(1);
  });

  it("flags the second of two identical rows in one file", () => {
    const rows = read("Company\nAcme\nAcme").rows;
    expect(rows.map((row) => row.duplicate)).toEqual([false, true]);
  });

  it("rejects figures outside the ranges the form enforces", () => {
    const rows = read(
      ["Company,Open Deals,Win Probability", "Acme,900,50", "Beta,2,140"].join("\n"),
    ).rows;
    expect(rows[0]!.problems).toContain("Open deals must be 0 to 100.");
    expect(rows[1]!.problems).toContain("Win probability must be 0 to 100.");
  });

  it("numbers rows by their line in the file", () => {
    // So "row 7 has no name" points at row 7 of the spreadsheet, header
    // included, which is what the person is looking at.
    const rows = read("Company\nA\nB").rows;
    expect(rows.map((row) => row.line)).toEqual([2, 3]);
  });
});

describe("a file this product exported", () => {
  it("round-trips through export and import unchanged", () => {
    /*
     * The first file most people import is one they exported from here, and
     * every awkward case is in this one row: a comma in the name, a value
     * that starts with a character the formula guard escapes, the combined
     * segment column, and the "No activity" placeholder.
     */
    const exported = toCsv([
      [
        "Company",
        "Segment & Stage",
        "Account Owner",
        "Open Deals",
        "Pipeline Value",
        "Win Probability (%)",
        "Last Interaction Date",
        "Last Interaction",
      ],
      ["Acme, Inc", "Enterprise; Discovery", "dana@acme.test", 3, 312000, 64, "2026-04-03", "Note"],
      ["-Beta Holdings", "SMB", "", 0, 0, 0, "", "No activity"],
    ]);

    const { rows, fatal } = read(exported);
    expect(fatal).toBeNull();
    expect(rows).toHaveLength(2);

    expect(rows[0]).toMatchObject({
      name: "Acme, Inc",
      segment: "Enterprise",
      owner: { state: "matched", id: 2 },
      openDeals: 3,
      pipelineValue: 312000,
      winProbability: 64,
      interactionDate: "2026-04-03",
      interactionLabel: "Note",
      problems: [],
    });

    expect(rows[1]).toMatchObject({
      // The leading hyphen survived the formula guard in both directions.
      name: "-Beta Holdings",
      segment: "SMB",
      owner: { state: "none" },
      openDeals: 0,
      interactionDate: null,
      interactionLabel: null,
      problems: [],
    });
  });
});
