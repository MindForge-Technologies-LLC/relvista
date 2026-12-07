"use server";
import { isFavorite } from "@/lib/db/saved-views";

import { billingWriteError } from "@/lib/db/billing";

import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import {
  archiveCompanies,
  assignOwner,
  companyNames,
  createCompany,
  importCompanies,
  restoreCompanies,
  updateCompany,
} from "@/lib/db/companies";
import { importable, readImport } from "@/lib/import";
import {
  companyDetail,
  isWindowDays,
  type CompanyDetail,
} from "@/lib/db/company-detail";
import { listMembers, listOpenStages, type Member } from "@/lib/db/org";
import {
  companyScoreHistory,
  companyScores,
  isScoreKind,
  saveCompanyScores,
  type CompanyScore,
  type ScoreInput,
} from "@/lib/db/scores";

/**
 * Creating a company.
 *
 * ## This is a public endpoint
 *
 * A Server Action compiles to an action id and a POST route, so rendering the
 * dialog behind a signed-in page gates the UI and nothing else. The session is
 * resolved here and the organisation comes from it — never from the caller.
 *
 * Every field is validated here rather than only in the form. The form's
 * `required` attributes and number inputs are a convenience for people, not a
 * boundary: a POST that never touched the form skips all of them.
 *
 * ## The owner has to be real
 *
 * The picker used to list nineteen names from a fixture file. An owner id now
 * has to belong to somebody in this organisation, checked against memberships
 * — otherwise a crafted request could file deals under a user who is not a
 * member, and the foreign key would happily allow it.
 */

export type CreateCompanyInput = {
  name: string;
  segment: string | null;
  ownerId: number | null;
  logo: string | null;
  /** Whole currency units as typed; converted to minor units here. */
  pipelineValue: number;
  openDeals: number;
  winProbability: number;
  stageId: number | null;
  dealLabel: string;
  interactionDate: string | null;
  interactionLabel: string | null;
};

export type CreateCompanyResult =
  | { ok: true; id: number }
  | { ok: false; error: string };

const SEGMENTS = new Set(["Enterprise", "Mid-Market", "SMB", "Strategic"]);

/*
 * Logos arrive as base64 data URIs from a file picker, so the whole image
 * travels in the request and lands in a text column. 128KB of base64 is a
 * generous logo and a cheap row; past that it belongs in object storage.
 */
const MAX_LOGO_BYTES = 128 * 1024;

/**
 * The four fields that describe an account, validated once.
 *
 * Creating and editing a company check exactly the same things, and two
 * copies of that is how one of them ends up allowing a 200-character name
 * while the other stops at 100. The caller supplies the raw input; what
 * comes back is either a reason to show the person or values safe to write.
 *
 * The owner is the part that has to hit the database: an id is only
 * acceptable if it belongs to somebody in this organisation. The foreign key
 * would happily accept any user row, so without this a crafted request could
 * file an account under someone who was never a member.
 */
type IdentityInput = {
  name?: unknown;
  segment?: string | null;
  ownerId?: number | null;
  logo?: string | null;
};

type IdentityFields = {
  name: string;
  segment: string | null;
  ownerId: number | null;
  logoUrl: string | null;
};

async function readIdentity(
  input: IdentityInput,
  orgId: number,
): Promise<
  { ok: true; fields: IdentityFields } | { ok: false; error: string }
> {
  const name = String(input.name ?? "").trim();
  // Matches the column's CHECK, so the message is about the name rather than
  // a constraint violation nobody can act on.
  if (name.length < 1 || name.length > 200) {
    return {
      ok: false,
      error: "A company name is required, up to 200 characters.",
    };
  }

  const segment =
    input.segment && SEGMENTS.has(input.segment) ? input.segment : null;

  let ownerId: number | null = null;
  if (input.ownerId !== null && input.ownerId !== undefined) {
    const members = await listMembers(orgId);
    const member = members.find((m) => m.id === Number(input.ownerId));
    if (!member)
      return { ok: false, error: "That owner is not in this workspace." };
    ownerId = member.id;
  }

  let logoUrl: string | null = null;
  if (input.logo) {
    if (!input.logo.startsWith("data:image/")) {
      return { ok: false, error: "The logo must be an image." };
    }
    if (input.logo.length > MAX_LOGO_BYTES) {
      return {
        ok: false,
        error: "That logo is too large — use one under 128KB.",
      };
    }
    logoUrl = input.logo;
  }

  return { ok: true, fields: { name, segment, ownerId, logoUrl } };
}

function wholeNumber(value: unknown, max: number) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
}

export async function createCompanyAction(
  input: CreateCompanyInput,
): Promise<CreateCompanyResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot add companies." };
  }

  const identity = await readIdentity(input, context.org.id);
  if (!identity.ok) return { ok: false, error: identity.error };
  const { name, segment, ownerId, logoUrl } = identity.fields;

  const pipelineValue = wholeNumber(input.pipelineValue, 1_000_000_000);
  const openDeals = wholeNumber(input.openDeals, 100);
  const winProbability = wholeNumber(input.winProbability, 100);
  if (pipelineValue === null)
    return { ok: false, error: "Pipeline value looks wrong." };
  if (openDeals === null)
    return { ok: false, error: "Open deals must be 0 to 100." };
  if (winProbability === null)
    return { ok: false, error: "Win probability must be 0 to 100." };

  let interactionDate: string | null = null;
  if (input.interactionDate) {
    const parsed = Date.parse(`${input.interactionDate}T12:00:00Z`);
    if (Number.isNaN(parsed))
      return { ok: false, error: "That date is not valid." };
    interactionDate = new Date(parsed).toISOString();
  }

  try {
    const { id } = await createCompany(context.org.id, context.user.id, {
      name,
      segment,
      ownerId,
      logoUrl,
      // Cents. The form asks for whole units; the database stores minor ones
      // so a pipeline summed as floats cannot disagree with itself.
      pipelineValueMinor: pipelineValue * 100,
      openDeals,
      winProbability,
      stageId: input.stageId ?? null,
      dealLabel: String(input.dealLabel ?? "New Logo").slice(0, 60),
      interactionDate,
      interactionLabel: input.interactionLabel
        ? String(input.interactionLabel).slice(0, 200)
        : null,
    });

    refresh();
    return { ok: true, id };
  } catch (error) {
    // The message is shown in the dialog, so it must not leak SQL or a
    // connection string.
    const message = error instanceof Error ? error.message : "Unknown error";
    return {
      ok: false,
      error: message.includes("pipeline stage")
        ? message
        : "Could not save this company. Please try again.",
    };
  }
}

/**
 * The numbers behind the detail panel, for one account over one window.
 *
 * ## Why it is not a prop
 *
 * The panel is an overlay over a list of up to five hundred rows, and its
 * figures are four aggregates each. Loading them with the page to satisfy the
 * one account that might be opened is four queries per row on every render of
 * a screen where most rows are never clicked.
 *
 * It also has to reload when the window changes, which a prop cannot do
 * without a navigation.
 *
 * ## The window is checked, not trusted
 *
 * `days` reaches SQL as a bound integer either way, so this is not about
 * injection — it is about a caller asking for a ten-year window on a table
 * with no upper bound on rows. Three values are offered and three are
 * accepted.
 */
export type CompanyDetailResult =
  | {
      ok: true;
      detail: CompanyDetail;
      scores: CompanyScore[];
      /** Superseded scores, newest first. See `companyScoreHistory`. */
      history: CompanyScore[];
      /** Pinned to this person's sidebar. */
      starred: boolean;
    }
  | { ok: false; error: string };

export async function loadCompanyDetailAction(
  companyId: number,
  days: number,
): Promise<CompanyDetailResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };

  const id = Math.floor(Number(companyId));
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, error: "That is not a company." };
  }

  const window = Math.floor(Number(days));
  if (!isWindowDays(window)) {
    return { ok: false, error: "That is not a window this reports on." };
  }

  // Null for another tenant's id and for one that does not exist, which is
  // the same answer on purpose: the id came from a click, so a miss means the
  // row moved or the id was guessed.
  //
  // The scores do not depend on the window and are fetched with it anyway:
  // one round trip for a panel beats a second action firing on open, and the
  // query is an index lookup of at most three rows.
  const [detail, scores, history, starred] = await Promise.all([
    companyDetail(context.org.id, id, window),
    companyScores(context.org.id, id),
    companyScoreHistory(context.org.id, id),
    isFavorite(context.org.id, context.user.id, "company", id),
  ]);
  if (!detail)
    return { ok: false, error: "That account is not in this workspace." };

  return { ok: true, detail, scores, history, starred };
}

/**
 * Saving the three score cards.
 *
 * ## All three at once
 *
 * The panel has one Save button, so this takes the whole set. Nothing is
 * written for a card whose rating and verdict already match the current
 * one — otherwise opening the panel and pressing Save would append three
 * rows and restamp three judgements with the name of whoever happened to
 * look at them.
 *
 * ## Viewers do not score
 *
 * The same rule as creating a company. A viewer can read the assessments
 * and cannot leave one, which is what the role is for.
 */
export type SaveScoresResult =
  | { ok: true; scores: CompanyScore[] }
  | { ok: false; error: string };

export async function saveCompanyScoresAction(
  companyId: number,
  input: { kind: string; stars: number; verdict: string | null }[],
): Promise<SaveScoresResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot score accounts." };
  }

  const id = Math.floor(Number(companyId));
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, error: "That is not a company." };
  }

  const scores: ScoreInput[] = [];
  const seen = new Set<string>();

  for (const raw of input ?? []) {
    const kind = String(raw?.kind ?? "");
    if (!isScoreKind(kind)) continue;
    // A payload naming the same card twice would write two rows and leave
    // which one is current up to the insert order.
    if (seen.has(kind))
      return { ok: false, error: "That card was sent twice." };
    seen.add(kind);

    const stars = Math.floor(Number(raw?.stars));
    // Zero is "not scored", which is an absence rather than a value — there
    // is nothing to write and nothing wrong with the request.
    if (stars === 0) continue;
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      return { ok: false, error: "A score is one to five stars." };
    }

    const trimmed = String(raw?.verdict ?? "").trim();
    if (trimmed.length > 120) {
      return { ok: false, error: "A verdict runs to 120 characters." };
    }

    scores.push({ kind, stars, verdict: trimmed.length > 0 ? trimmed : null });
  }

  // Nothing to write is not nothing to return: the panel repaints from this,
  // and an empty list would blank three cards that are still scored.
  if (scores.length === 0) {
    return { ok: true, scores: await companyScores(context.org.id, id) };
  }

  const saved = await saveCompanyScores(
    context.org.id,
    context.user.id,
    id,
    scores,
  );
  if (!saved)
    return { ok: false, error: "That account is not in this workspace." };

  return { ok: true, scores: saved };
}

/**
 * Assigning the companies table's selection to an owner.
 *
 * ## Why the owner is looked up rather than trusted
 *
 * The same reason the new-company form's owner is: a foreign key to `users`
 * is satisfied by anybody in the product, not by a colleague. Without the
 * membership check a crafted request could file a competitor's book of
 * business under somebody who has never been in this workspace, and the
 * constraint would allow it.
 *
 * ## Ids are not checked, and do not need to be
 *
 * The UPDATE runs inside the tenant scope, so another organisation's id in
 * the array matches no row — the policy removed those rows from the
 * statement's view before it ran. The count that comes back is of rows
 * actually changed, which is what the page reports.
 */
export type AssignOwnerResult =
  | { ok: true; assigned: number }
  | { ok: false; error: string };

/** One click should not be able to re-file an entire book of business. */
const MAX_ASSIGN = 500;

export async function assignOwnerAction(
  companyIds: number[],
  ownerId: number | null,
): Promise<AssignOwnerResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot reassign accounts." };
  }

  const ids = idList(companyIds);

  if (ids.length === 0) return { ok: false, error: "Nothing is selected." };
  if (ids.length > MAX_ASSIGN) {
    return {
      ok: false,
      error: `That is more than ${MAX_ASSIGN} accounts at once.`,
    };
  }

  let owner: number | null = null;
  if (ownerId !== null && ownerId !== undefined) {
    const members = await listMembers(context.org.id);
    const member = members.find(
      (candidate) => candidate.id === Number(ownerId),
    );
    if (!member)
      return { ok: false, error: "That owner is not in this workspace." };
    owner = member.id;
  }

  const assigned = await assignOwner(
    context.org.id,
    context.user.id,
    ids,
    owner,
  );

  refresh();
  return { ok: true, assigned };
}

/**
 * Editing an account, archiving one, and putting it back.
 *
 * ## Who may
 *
 * Everyone except a viewer, which is the same bar as creating one. The
 * alternative — letting a member add an account but needing an admin to fix
 * or remove it — means the person who made the typo cannot undo it, so the
 * mistake sits on the screen until somebody senior has a spare minute. A
 * role that can create should be able to correct.
 *
 * ## Archiving is reversible, and says so
 *
 * `archiveCompanyAction` returns the id it archived so the caller can offer
 * an undo. That is the whole safety story for a destructive-looking button:
 * nothing is deleted, the deals and activities stay, and one click puts the
 * account back.
 */
export type UpdateCompanyInput = {
  revision: number;
  companyId: number;
  name: string;
  segment: string | null;
  ownerId: number | null;
  logo: string | null;
};

export type CompanyWriteActionResult =
  | { ok: true; companyId: number }
  | { ok: false; error: string };

/** A company id off the wire is a number from a stranger until checked. */
function companyIdFrom(value: unknown) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * A selection off the wire: deduplicated, positive integers only.
 *
 * Deduplicated because the same id twice would be counted twice in what the
 * caller is told it did, and the array goes straight into `= ANY(...)` where
 * a repeat is silently harmless and therefore silently misreported.
 */
function idList(values: number[] | undefined) {
  return Array.from(
    new Set(
      (values ?? [])
        .map((value) => Math.floor(Number(value)))
        .filter((value) => Number.isInteger(value) && value > 0),
    ),
  );
}

export async function updateCompanyAction(
  input: UpdateCompanyInput,
): Promise<CompanyWriteActionResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot edit companies." };
  }

  const companyId = companyIdFrom(input.companyId);
  if (companyId === null)
    return { ok: false, error: "That company is not available." };

  const identity = await readIdentity(input, context.org.id);
  if (!identity.ok) return { ok: false, error: identity.error };

  try {
    const result = await updateCompany(
      context.org.id,
      context.user.id,
      companyId,
      { ...identity.fields, revision: input.revision },
    );
    // Another tenant's id, a bad id and an already-archived account all land
    // here, and the message deliberately does not distinguish them: which
    // ids exist in someone else's workspace is not this caller's business.
    if (!result.ok)
      return {
        ok: false,
        error:
          result.reason === "conflict"
            ? "This account changed while you were editing. Your draft is still here; copy it before reopening to review the latest version."
            : "That company is no longer available.",
      };

    refresh();
    return { ok: true, companyId };
  } catch {
    return {
      ok: false,
      error: "Could not save this company. Please try again.",
    };
  }
}

export type ArchiveResult =
  | { ok: true; companies: { id: number; name: string }[] }
  | { ok: false; error: string };

export async function archiveCompaniesAction(
  companyIds: number[],
): Promise<ArchiveResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot archive accounts." };
  }

  const ids = idList(companyIds);
  if (ids.length === 0) return { ok: false, error: "Nothing is selected." };
  if (ids.length > MAX_ASSIGN) {
    return {
      ok: false,
      error: `That is more than ${MAX_ASSIGN} accounts at once.`,
    };
  }

  try {
    const companies = await archiveCompanies(
      context.org.id,
      context.user.id,
      ids,
    );

    refresh();
    return { ok: true, companies };
  } catch {
    return { ok: false, error: "Could not archive. Please try again." };
  }
}

export async function restoreCompaniesAction(
  companyIds: number[],
): Promise<ArchiveResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot restore accounts." };
  }

  const ids = idList(companyIds);
  if (ids.length === 0) return { ok: false, error: "Nothing to restore." };
  if (ids.length > MAX_ASSIGN) {
    return {
      ok: false,
      error: `That is more than ${MAX_ASSIGN} accounts at once.`,
    };
  }

  try {
    const companies = await restoreCompanies(
      context.org.id,
      context.user.id,
      ids,
    );

    refresh();
    return { ok: true, companies };
  } catch {
    return { ok: false, error: "Could not restore. Please try again." };
  }
}

/**
 * Importing a CSV of accounts.
 *
 * ## The server parses the file, not the browser
 *
 * The dialog parses it too, to show a preview — but what travels here is the
 * raw text, and this re-reads it with the workspace's real members and real
 * account names. The alternative is accepting rows the client says are fine,
 * which makes a preview into a security boundary and hands anybody who can
 * POST an action id the ability to file accounts under a non-member, past
 * the row cap, with a two-thousand-character name.
 *
 * It also means the preview cannot disagree with the result: both sides run
 * `readImport`, so what the dialog counted is what gets written.
 *
 * ## Duplicates are the caller's decision
 *
 * Skipping accounts whose name is already in the workspace is the default,
 * because the common case is somebody re-importing a file they have already
 * loaded once. It is a checkbox rather than a rule: two genuinely different
 * accounts can share a name, and a CRM that refuses to hold both is wrong in
 * a way the person cannot work around.
 */
export type ImportCompaniesResult =
  | {
      ok: true;
      imported: number;
      deals: number;
      skippedDuplicates: number;
      skippedProblems: number;
      /** No open stage exists, so pipeline figures could not become deals. */
      noStage: boolean;
    }
  | { ok: false; error: string };

/*
 * 500 rows of this product's own export is about 40KB. Two megabytes is a
 * generous ceiling for a file that cannot hold more than `MAX_IMPORT_ROWS`
 * records anyway, and it stops a server action being handed a 500MB string.
 */
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export async function importCompaniesAction(
  text: string,
  skipDuplicates: boolean,
): Promise<ImportCompaniesResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot import companies." };
  }

  const csv = String(text ?? "");
  if (csv.length === 0) return { ok: false, error: "That file is empty." };
  if (csv.length > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      error: "That file is over 2MB. Split it and import in parts.",
    };
  }

  const [members, names] = await Promise.all([
    listMembers(context.org.id),
    companyNames(context.org.id),
  ]);

  const reading = readImport(csv, { members, existingNames: names });
  if (reading.fatal) return { ok: false, error: reading.fatal };

  const rows = importable(reading.rows, skipDuplicates);
  if (rows.length === 0) {
    return { ok: false, error: "Nothing in that file can be imported." };
  }

  /*
   * One stage for the whole file. A CSV has no pipeline column, so deals go
   * to the default pipeline's first open stage — `listOpenStages` orders by
   * `is_default DESC, position`, so the first row is exactly that. A
   * workspace with no open stage still gets its companies; it just gets no
   * deals, and the result says so rather than silently dropping the figures.
   */
  const stages = await listOpenStages(context.org.id);
  const stageId = stages[0]?.id ?? null;

  try {
    const { companies, deals } = await importCompanies(
      context.org.id,
      context.user.id,
      rows.map((row) => ({
        name: row.name,
        segment: row.segment,
        ownerId: row.owner.state === "matched" ? row.owner.id : null,
        // Cents. The file states whole units, the database stores minor
        // ones, and the conversion happens once, here.
        pipelineValueMinor: Math.round(row.pipelineValue * 100),
        openDeals: row.openDeals,
        winProbability: row.winProbability,
        interactionDate: row.interactionDate
          ? new Date(`${row.interactionDate}T12:00:00Z`).toISOString()
          : null,
        interactionLabel: row.interactionLabel,
      })),
      stageId,
    );

    refresh();
    return {
      ok: true,
      imported: companies.length,
      deals,
      skippedDuplicates: skipDuplicates
        ? reading.rows.filter(
            (row) => row.duplicate && row.problems.length === 0,
          ).length
        : 0,
      skippedProblems: reading.rows.filter((row) => row.problems.length > 0)
        .length,
      noStage: stageId === null && rows.some((row) => row.openDeals > 0),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return {
      ok: false,
      error: message.includes("pipeline stage")
        ? message
        : "Could not import this file. Nothing was saved.",
    };
  }
}

/**
 * What the preview needs to be accurate: who is in the workspace, and which
 * account names are taken.
 *
 * Members are already on the page, but the names are not, and a preview that
 * cannot say "you already have forty of these" is the preview people press
 * Import on twice.
 */
export type ImportContextResult =
  | { ok: true; members: Member[]; names: string[] }
  | { ok: false; error: string };

export async function importContextAction(): Promise<ImportContextResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };

  const [members, names] = await Promise.all([
    listMembers(context.org.id),
    companyNames(context.org.id),
  ]);

  return { ok: true, members, names };
}
