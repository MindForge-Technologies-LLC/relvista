export type CsvCell = string | number;

function escapeCell(cell: CsvCell) {
  let value = String(cell);
  if (/^[=+\-@\t\r]/.test(value)) value = `'${value}`;
  if (/[",\r\n]/.test(value)) value = `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function toCsv(rows: CsvCell[][]) {
  return rows.map((row) => row.map(escapeCell).join(",")).join("\r\n");
}

export function downloadCsv(filename: string, rows: CsvCell[][]) {
  const blob = new Blob(["﻿", toCsv(rows)], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * Reading a CSV back in.
 *
 * Export has been here since the prototype and import never was, which is
 * the asymmetry that matters: people will put their book of business into
 * whatever they can load it into, and a CRM they have to retype is one they
 * do not adopt.
 *
 * ## Why this is hand-written rather than a split on commas
 *
 * Because every real export contains the three things a split cannot
 * survive: a comma inside a quoted company name, a newline inside an
 * address, and a doubled quote standing for one. Salesforce, HubSpot and
 * Excel all emit all three. This is RFC 4180 — quoted fields, `""` for a
 * literal quote, and CR, LF or CRLF as the line ending, because Excel on
 * Windows writes CRLF and the same file saved on a Mac does not.
 */
export function parseCsv(text: string, strict = false): string[][] {
  // Excel writes a UTF-8 BOM and then the first header reads "﻿Company",
  // which matches no column name. `downloadCsv` above writes one too.
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  let i = 0;

  const endField = () => {
    row.push(unescapeCell(field));
    field = "";
    closedQuote = false;
  };

  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  while (i < input.length) {
    const char = input[i]!;

    if (quoted) {
      if (char === '"') {
        // A doubled quote inside a quoted field is one literal quote; a
        // single one closes the field.
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        closedQuote = true;
        i += 1;
        continue;
      }
      field += char;
      i += 1;
      continue;
    }

    if (strict && closedQuote && char !== "," && char !== "\r" && char !== "\n") {
      throw new Error("Unexpected text after a quoted CSV field.");
    }
    if (strict && char === '"' && field.length > 0) {
      throw new Error("Quote inside an unquoted CSV field.");
    }
    if (char === '"' && field.length === 0) {
      quoted = true;
      i += 1;
      continue;
    }

    if (char === ",") {
      endField();
      i += 1;
      continue;
    }

    if (char === "\r" || char === "\n") {
      endRow();
      // CRLF is one line ending, not two.
      i += char === "\r" && input[i + 1] === "\n" ? 2 : 1;
      continue;
    }

    field += char;
    i += 1;
  }

  if (strict && quoted) throw new Error("Unclosed quote in CSV.");
  // A file ending in a newline has no final row; one ending mid-field does.
  if (field.length > 0 || row.length > 0 || quoted) endRow();

  // A trailing blank line, and any blank line in the middle, is not a record.
  return rows.filter((cells) => cells.some((cell) => cell.length > 0));
}

/**
 * Undoing the formula-injection guard `escapeCell` adds.
 *
 * Export prefixes an apostrophe to any value starting with `=`, `+`, `-`,
 * `@`, tab or CR, so a spreadsheet treats it as text rather than running it.
 * Without the inverse here, exporting and re-importing turns "-5" into
 * "'-5" and does it again on every round trip.
 *
 * The test is deliberately narrow: the apostrophe is only stripped when the
 * character after it is one the guard actually escapes. A company genuinely
 * called "'Round the Clock" keeps its apostrophe.
 */
function unescapeCell(value: string) {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}
