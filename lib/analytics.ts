/**
 * Google Analytics 4 measurement ID for Relvista's public pages.
 *
 * In the repository on purpose, like the Clerk publishable key in
 * wrangler.jsonc: it is public (every visitor who accepts downloads it), and
 * the public pages are prerendered at build time, where Cloudflare Workers
 * Builds has no dashboard variables to inline. A value that must travel with
 * the commit that needs it lives in the commit.
 *
 * Null turns analytics off entirely: no banner, no "Cookie settings" link.
 * Stream "Relvista public pages" of property "Relvista", in the MindForge
 * Technologies Analytics account. Enhanced measurement is OFF on
 * that stream on purpose: its automatic history-change page views would
 * follow a visitor into the workspace.
 */
// The public export (scripts/oss-export.mjs) sets this line to null, so self-hosted installs ship without ours;
// they can set NEXT_PUBLIC_GA_MEASUREMENT_ID at build time instead.
const CLOUD_GA_MEASUREMENT_ID: string | null = null;
export const GA_MEASUREMENT_ID: string | null =
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || CLOUD_GA_MEASUREMENT_ID;
