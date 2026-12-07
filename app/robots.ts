import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { SITE_URL, absoluteUrl } from "@/lib/seo";
import { selfHosted } from "@/lib/self-hosted";

const CANONICAL_HOST = new URL(SITE_URL).host;

export default async function robots(): Promise<MetadataRoute.Robots> {
  const host = (await headers()).get("host");

  // A self-hosted install is somebody's private CRM: nothing on it should be indexed.
  if (selfHosted()) return { rules: { userAgent: "*", disallow: "/" } };

  if (host !== CANONICAL_HOST) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }

  return {
    /*
     * The landing page is the public surface; everything else answers 307
     * to a crawler anyway, and saying so saves the round trip. `/join/`
     * matters most: an invitation link is a bearer credential and has no
     * business in an index or a crawler's logs. The join page also sends
     * `noindex`, which is the half that binds — robots.txt is a request.
     */
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/join/",
        "/sign-in",
        "/sign-up",
        "/companies",
        "/calendar",
        "/deals",
        "/forecast",
        "/activities",
        "/contacts",
        "/sequences",
        "/invite",
        "/billing",
        "/help",
        "/teams/",
        "/reports/",
        "/pipelines/",
      ],
    },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
