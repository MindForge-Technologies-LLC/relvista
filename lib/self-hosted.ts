/**
 * Self-hosted mode: RELVISTA_SELF_HOSTED=true.
 *
 * The open-source edition is one free workspace on the operator's own server. Plans, billing, the pricing and
 * marketing pages and Relvista Cloud's legal pages only exist on Relvista Cloud. In this mode:
 *   - every feature is on, with no editor limit (lib/db/billing.ts);
 *   - the first person to sign in creates the workspace; everyone else joins by invitation (app/(app)/layout.tsx);
 *   - the public marketing, pricing and billing routes redirect into the app (proxy.ts);
 *   - help pages and emails name the operator from RELVISTA_OPERATOR_NAME / RELVISTA_OPERATOR_URL, and /privacy and
 *     /terms go to RELVISTA_PRIVACY_URL / RELVISTA_TERMS_URL when set.
 * It is read at request time, so a Docker image or a Worker can be switched without a rebuild.
 */
export function selfHosted(): boolean {
  return /^(1|true|yes)$/i.test(process.env.RELVISTA_SELF_HOSTED?.trim() ?? "");
}

function httpUrl(value: string | undefined): string | null {
  const v = value?.trim();
  return v && /^https?:\/\/[^\s]+$/i.test(v) ? v : null;
}

/** Who runs a self-hosted install. Null on Relvista Cloud, where lib/company.ts COMPANY applies. */
export function selfHostedOperator(): { name: string; website: string | null } | null {
  if (!selfHosted()) return null;
  return { name: process.env.RELVISTA_OPERATOR_NAME?.trim() || "your administrator", website: httpUrl(process.env.RELVISTA_OPERATOR_URL) };
}

/** Where /privacy and /terms send people on a self-hosted install (null: back into the app). */
export function selfHostedPolicyUrl(kind: "privacy" | "terms"): string | null {
  return httpUrl(kind === "privacy" ? process.env.RELVISTA_PRIVACY_URL : process.env.RELVISTA_TERMS_URL);
}
