import type { Metadata } from "next";
import {
  FREE_EDITOR_LIMIT,
  PLAN_EDITOR_MINOR,
  TRIAL_DAYS,
  usd,
} from "@/lib/pricing";

export const SITE_NAME = "Relvista";
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://example.com";
export const SITE_DESCRIPTION = "Company pipeline for the sales team.";
/*
 * The share card. It pointed at "/opengraph-image.jpg" until 9 November 2026
 * and no such file had ever existed in the repository, so every link posted
 * to Slack, iMessage, LinkedIn or X rendered a broken card — the one surface
 * where a product gets exactly one impression. Nothing failed loudly, because
 * a missing og:image is a 404 a crawler swallows.
 *
 * It is a real file in public/ rather than a generated route: `next/og`
 * rasterises through WASM, and the Worker is not the place to discover that
 * at request time.
 */
export const DEFAULT_OG_IMAGE = "/opengraph-image.png";
export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;

export function absoluteUrl(path: string) {
  return new URL(path, SITE_URL).toString();
}

export type SiteRoute = {
  path: string;
  title: string;
  description: string;
  changeFrequency?:
    | "always"
    | "hourly"
    | "daily"
    | "weekly"
    | "monthly"
    | "yearly"
    | "never";
  priority?: number;
};

/*
 * Only what a stranger may see.
 *
 * `/` used to be the companies table and was listed here as "Companies",
 * which was already odd — a sitemap entry for a page that answers 307 to
 * everyone who is not signed in. It is the landing page now, and it is the
 * only route in the application a crawler has any business visiting: every
 * other one is behind auth, and `/join/<token>` carries a live credential.
 */
export const SITE_ROUTES: SiteRoute[] = [
  {
    path: "/",
    title: SITE_NAME,
    description:
      "Accounts, a deal board and a weighted forecast that agree with each other.",
    changeFrequency: "weekly",
    priority: 1,
  },
  /*
   * The four prose pages a buyer reads before trusting the product with
   * their customers' data. Public, indexable, and the only other routes a
   * crawler has reason to visit.
   */
  {
    path: "/pricing",
    title: "Pricing",
    description: `Free for up to ${FREE_EDITOR_LIMIT} editors. Standard US${usd(PLAN_EDITOR_MINOR.standard)} and Premium US${usd(PLAN_EDITOR_MINOR.premium)} per editor per month, free viewers, ${TRIAL_DAYS}-day Premium trial.`,
    changeFrequency: "monthly",
    priority: 0.8,
  },
  {
    path: "/security",
    title: "Security",
    description: "How workspace data is isolated, encrypted, recorded and backed up.",
    changeFrequency: "monthly",
    priority: 0.6,
  },
  {
    path: "/how-it-works",
    title: "How the numbers work",
    description: "Why account totals, the deal board and the forecast always agree.",
    changeFrequency: "monthly",
    priority: 0.6,
  },
  /*
   * Guides (30 Nov 2026): the first pages here written for a search rather
   * than for a buyer already on the site. Method first, product second.
   */
  {
    path: "/guides",
    title: "Guides",
    description: "Practical guides for small sales teams.",
    changeFrequency: "monthly",
    priority: 0.6,
  },
  {
    path: "/guides/spreadsheet-to-crm",
    title: "How to move your sales spreadsheet into a CRM",
    description: "Split one sheet into accounts, contacts and deals, import in order and check the totals.",
    changeFrequency: "monthly",
    priority: 0.6,
  },
  {
    path: "/guides/weekly-sales-pipeline-review",
    title: "A weekly pipeline review agenda",
    description: "Overdue close dates, undated and postponed deals and missing next actions, in half an hour.",
    changeFrequency: "monthly",
    priority: 0.6,
  },
  {
    path: "/privacy",
    title: "Privacy",
    description: "What is stored, who processes it, retention, export and erasure.",
    changeFrequency: "yearly",
    priority: 0.3,
  },
  {
    path: "/terms",
    title: "Terms",
    description: "Trial, subscription, data, acceptable use and liability.",
    changeFrequency: "yearly",
    priority: 0.3,
  },
];

type PageMetadataOptions = {
  title: string;
  description: string;
  path: string;
  image?: string;
};

export function pageMetadata({
  title,
  description,
  path,
  image = DEFAULT_OG_IMAGE,
}: PageMetadataOptions): Metadata {
  const url = absoluteUrl(path);

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      locale: "en",
      type: "website",
      url,
      siteName: SITE_NAME,
      title,
      description,
      images: [{ url: absoluteUrl(image), ...OG_IMAGE_SIZE }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [absoluteUrl(image)],
    },
  };
}
