import { parseCsv } from "@/lib/csv";
import { matchColumns, MAX_IMPORT_ROWS } from "@/lib/import";

export const MAX_DEAL_IMPORT_BYTES = 2 * 1024 * 1024;
export type DealImportField =
  | "name"
  | "company"
  | "pipeline"
  | "stage"
  | "value"
  | "currency"
  | "owner"
  | "probability"
  | "expectedClose"
  | "closedDate";
const ALIASES: Record<DealImportField, string[]> = {
  name: ["name", "deal", "dealname", "opportunity", "opportunityname"],
  company: ["company", "companyname", "account", "accountname"],
  pipeline: ["pipeline", "pipelinename"],
  stage: ["stage", "dealstage", "stagename"],
  value: ["value", "amount", "dealvalue"],
  currency: ["currency", "currencycode"],
  owner: ["owner", "owneremail", "dealowner"],
  probability: ["probability", "winprobability"],
  expectedClose: ["expectedclose", "expectedclosedate", "closedate"],
  closedDate: ["closeddate", "actualclosedate"],
};

export type DealImportContext = {
  companies: { id: number; name: string }[];
  pipelines: { id: number; name: string }[];
  stages: {
    id: number;
    pipelineId: number;
    name: string;
    probability: number;
    outcome: "open" | "won" | "lost";
  }[];
  members: { id: number; name: string; email: string }[];
  existing: { name: string; companyId: number; pipelineId: number }[];
};
export type DealImportRow = {
  line: number;
  name: string;
  company: string;
  pipeline: string;
  stage: string;
  companyId: number | null;
  pipelineId: number | null;
  stageId: number | null;
  ownerId: number | null;
  valueMinor: number;
  probability: number;
  expectedClose: string | null;
  closedDate: string | null;
  duplicate: boolean;
  problems: string[];
};
export type DealImportReading = { rows: DealImportRow[]; fatal: string | null };
const normalize = (value: string) => value.trim().toLowerCase();
const key = (row: {
  name: string;
  companyId: number | null;
  pipelineId: number | null;
}) => JSON.stringify([normalize(row.name), row.companyId, row.pipelineId]);

/** Decimal text becomes integer cents without ever multiplying a float. */
export function dealImportMoney(raw: string): number | null {
  const text = raw.trim().replace(/^\$\s*/, "");
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.replaceAll(",", "").split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents <= 100_000_000_000 ? cents : null;
}

function date(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || raw.startsWith("0000")) return false;
  const parsed = new Date(`${raw}T00:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === raw
  );
}

export function readDealImport(
  text: string,
  context: DealImportContext,
  defaultPipelineId: number,
): DealImportReading {
  let table: string[][];
  try {
    table = parseCsv(text, true);
  } catch {
    return {
      rows: [],
      fatal:
        "Invalid CSV quoting. Check quoted fields and save the file again.",
    };
  }
  const columns = matchColumns<DealImportField>(table[0] ?? [], ALIASES);
  if (table.length < 2)
    return {
      rows: [],
      fatal: "Choose a CSV with a header and at least one deal.",
    };
  if (table.length - 1 > MAX_IMPORT_ROWS)
    return {
      rows: [],
      fatal: `Import up to ${MAX_IMPORT_ROWS} rows at a time.`,
    };
  for (const field of ["name", "company", "stage", "value"] as const) {
    if (columns[field] === undefined)
      return { rows: [], fatal: `Missing ${field} column.` };
  }
  const seen = new Set(context.existing.map(key));
  const rows = table.slice(1).map((cells, index): DealImportRow => {
    const at = (field: DealImportField) =>
      (cells[columns[field] ?? -1] ?? "").trim();
    const problems: string[] = [];
    if (cells.length > table[0]!.length)
      problems.push("More cells than columns. Quote values containing commas.");
    // Ambiguous names are errors, including within one pipeline. Picking the
    // first match would turn a spelling into a silent reassignment.
    function match<T extends { name: string }>(
      label: string,
      choices: T[],
      kind: string,
    ): T | undefined {
      const hits = choices.filter(
        (item) => normalize(item.name) === normalize(label),
      );
      if (hits.length !== 1)
        problems.push(
          hits.length
            ? `${kind} is ambiguous: ${label}.`
            : `${kind} not found: ${label || "(empty)"}.`,
        );
      return hits.length === 1 ? hits[0] : undefined;
    }
    const name = at("name");
    if (!name || name.length > 200)
      problems.push("Deal name must be 1–200 characters.");
    const company = match(at("company"), context.companies, "Company");
    const pipeline = at("pipeline")
      ? match(at("pipeline"), context.pipelines, "Pipeline")
      : context.pipelines.find((item) => item.id === defaultPipelineId);
    if (!pipeline && !at("pipeline"))
      problems.push("The selected pipeline is no longer available.");
    const stage = pipeline
      ? match(
          at("stage"),
          context.stages.filter((item) => item.pipelineId === pipeline.id),
          "Stage",
        )
      : undefined;
    let ownerId: number | null = null;
    if (at("owner")) {
      const emailMatches = context.members.filter(
        (member) => normalize(member.email) === normalize(at("owner")),
      );
      const owner =
        emailMatches.length === 1
          ? emailMatches[0]
          : match(at("owner"), context.members, "Owner");
      ownerId = owner?.id ?? null;
    }
    const valueMinor = dealImportMoney(at("value"));
    if (valueMinor === null)
      problems.push(
        "Value must be 0–1,000,000,000 USD, with at most two decimal places.",
      );
    // The current board and forecast aggregate in USD. Accepting mixed
    // currencies here would make their totals meaningless.
    if (at("currency") && at("currency").toUpperCase() !== "USD")
      problems.push("Only USD is supported.");
    const rawProbability = at("probability").replace(/%$/, "");
    const probability = rawProbability
      ? Number(rawProbability)
      : (stage?.probability ?? 0);
    if (
      at("probability") &&
      (!/^\d{1,3}$/.test(rawProbability) || probability > 100)
    )
      problems.push("Probability must be a whole number from 0 to 100.");
    const expectedClose = at("expectedClose") || null;
    const closedDate = at("closedDate") || null;
    if (expectedClose && !date(expectedClose))
      problems.push("Expected close must be a real YYYY-MM-DD date.");
    if (closedDate && !date(closedDate))
      problems.push("Closed date must be a real YYYY-MM-DD date.");
    // Importing old wins must not pretend they closed today in the reports.
    if (stage && stage.outcome !== "open" && !closedDate)
      problems.push("Won/lost deals require their actual closed date.");
    if (stage?.outcome === "open" && closedDate)
      problems.push("Open deals cannot have an actual closed date.");
    if (cells.some((cell) => cell.includes("\0")))
      problems.push("Row contains an invalid null character.");
    const row = {
      line: index + 2,
      name,
      company: at("company"),
      pipeline: pipeline?.name ?? at("pipeline"),
      stage: at("stage"),
      companyId: company?.id ?? null,
      pipelineId: pipeline?.id ?? null,
      stageId: stage?.id ?? null,
      ownerId,
      valueMinor: valueMinor ?? 0,
      probability,
      expectedClose,
      closedDate,
      duplicate: false,
      problems,
    };
    row.duplicate = seen.has(key(row));
    // An invalid row cannot reserve the key of a later valid row.
    if (!problems.length) seen.add(key(row));
    return row;
  });
  return { rows, fatal: null };
}

export function importableDeals(
  reading: DealImportReading,
  skipDuplicates: boolean,
) {
  return reading.fatal
    ? []
    : reading.rows.filter(
        (row) => !row.problems.length && !(skipDuplicates && row.duplicate),
      );
}
