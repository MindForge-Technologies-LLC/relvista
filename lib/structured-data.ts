import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, absoluteUrl } from "@/lib/seo";
import { DEFAULT_OG_IMAGE } from "@/lib/seo";

/**
 * JSON-LD for the public landing page.
 *
 * ## Why the publisher points at another domain
 *
 * `@id` is how a crawler decides that two mentions are one thing. The
 * MindForge site declares `https://mindforgetech.net/#organization` and
 * describes it fully — legal name, registered address, contact point. Naming
 * the same `@id` here says "the company that publishes this product is that
 * company", rather than inviting Google and the answer engines to invent a
 * second, thinner organisation that happens to share a name. One entity
 * described well beats two described twice.
 *
 * ## What is deliberately absent
 *
 * `aggregateRating` and `review`: there are no customers and no reviews.
 * These two properties are the most abused in all of structured data and the
 * most reliably penalised, and a rating invented before the first sale is a
 * lie that ships under the company's name.
 *
 * `offers.price`: billing is per seat per month, but no price is published
 * anywhere yet and Stripe is not connected. An unpriced `offers` block is
 * worth less than no `offers` block; a guessed one is worth less than that.
 * Add it here the day the pricing page exists, not before.
 *
 * `FAQPage`: the landing page has a visible FAQ, but a commercial software
 * page should not promise FAQ rich results. Keep this graph focused on the
 * product and publisher rather than adding markup for a presumed ranking win.
 */

/**
 * Registered entity, as filed (Wyoming, filing ID 2026-002057835).
 *
 * The `www.` is load-bearing: this must be byte-identical to the `@id` the
 * MindForge site emits, which is built from `siteUrl` in that repo's
 * lib/site.ts. An `@id` that differs by a subdomain is a different node, and
 * the entity link this whole block exists for silently stops working.
 */
const PUBLISHER_ID = "https://www.mindforgetech.net/#organization";

export function landingPageJsonLd(featureList: string[]) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": PUBLISHER_ID,
        name: "MindForge",
        legalName: "MindForge Technologies LLC",
        url: "https://www.mindforgetech.net",
        sameAs: ["https://www.mindforgetech.net"],
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: SITE_NAME,
        url: SITE_URL,
        inLanguage: "en",
        publisher: { "@id": PUBLISHER_ID },
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${SITE_URL}/#software`,
        name: SITE_NAME,
        url: SITE_URL,
        description: SITE_DESCRIPTION,
        applicationCategory: "BusinessApplication",
        applicationSubCategory: "Customer Relationship Management",
        operatingSystem: "Web browser",
        browserRequirements: "Requires JavaScript and a modern browser.",
        image: absoluteUrl(DEFAULT_OG_IMAGE),
        inLanguage: "en",
        publisher: { "@id": PUBLISHER_ID },
        isPartOf: { "@id": `${SITE_URL}/#website` },
        featureList,
      },
    ],
  };
}
