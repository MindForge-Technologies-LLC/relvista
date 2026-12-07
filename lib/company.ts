import { selfHostedOperator } from "@/lib/self-hosted";

/**
 * Who sells this product, and how to reach them.
 *
 * One place, because the same facts appear on the help page, the privacy
 * notice, the terms and the security page, and a support address that is
 * right on three of them and stale on the fourth is how customers end up
 * writing into a void.
 *
 * ## The support address waits for the domain
 *
 * `NEXT_PUBLIC_SUPPORT_EMAIL` is set once a mailbox exists on the product's
 * own domain. Until then every "contact us" falls back to the company
 * website, deliberately: an invented support@ address that bounces is worse
 * than no address at all. It is public, not a secret — it is printed on the
 * pages — so it belongs in wrangler.jsonc `vars` next to the site URL.
 *
 * ## The entity
 *
 * MindForge Technologies LLC, a Wyoming limited liability company. That is
 * the contracting party named in the terms and the privacy notice. If the
 * selling entity ever changes, this is the line to change, and both legal
 * pages follow.
 */
export const COMPANY = {
  legalName: "MindForge Technologies LLC",
  shortName: "MindForge Technologies",
  jurisdiction: "the State of Wyoming, United States",
  website: "https://www.mindforgetech.net/",
} as const;

export function supportEmail(): string | null {
  const value = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim();
  return value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}

/** Where a "contact support" link should point: the inbox, or the website. */
export function supportHref(): string {
  const email = supportEmail();
  const operator = selfHostedOperator();
  if (operator) return email ? `mailto:${email}` : (operator.website ?? "/help");
  return email ? `mailto:${email}` : COMPANY.website;
}

/** How the support route reads in a sentence. */
export function supportLabel(): string {
  const operator = selfHostedOperator();
  if (operator) return supportEmail() ?? operator.name;
  return supportEmail() ?? "the contact form at mindforgetech.net";
}

/** The date the legal pages last changed in substance. */
export const LEGAL_UPDATED = "25 November 2026";

/** The name to print where a page or email says who provides the service. */
export function providerName(): string {
  return selfHostedOperator()?.name ?? COMPANY.legalName;
}
