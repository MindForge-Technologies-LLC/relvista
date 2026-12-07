import Link from "next/link";
import { PublicPage } from "@/components/public/public-page";
import { pageMetadata, SITE_NAME, SITE_ROUTES } from "@/lib/seo";

/*
 * /guides, the index the header's "Guides" link points at (30 Nov 2026).
 * Built from SITE_ROUTES so a guide added there appears here, in the
 * sitemap and in llms.txt together.
 */

export const metadata = pageMetadata({
  title: `Guides for small sales teams — ${SITE_NAME}`,
  description:
    "Practical guides for small sales teams: moving a spreadsheet into a CRM, running a weekly pipeline review, and more.",
  path: "/guides",
});

const GUIDES = SITE_ROUTES.filter((r) => r.path.startsWith("/guides/"));

export default function GuidesIndex() {
  return (
    <PublicPage
      title="Guides"
      intro="Methods for running a small sales pipeline, written to be useful whichever CRM you use. Where a step is done in Relvista, the guide says so."
    >
      <ul className="flex flex-col gap-3">
        {GUIDES.map((g) => (
          <li key={g.path}>
            <Link
              href={g.path}
              className="border-border bg-card hover:border-line-strong block rounded-2xl border p-5 transition-colors"
            >
              <h2 className="text-foreground text-[16px] font-medium">{g.title}</h2>
              <p className="text-subtle mt-1.5 text-[14px] leading-relaxed">{g.description}</p>
            </Link>
          </li>
        ))}
      </ul>
    </PublicPage>
  );
}
