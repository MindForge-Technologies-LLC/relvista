import { auth } from "@clerk/nextjs/server";
import Landing, { LANDING_FEATURES } from "@/components/landing/landing-page";
import { SITE_NAME, pageMetadata } from "@/lib/seo";
import { landingPageJsonLd } from "@/lib/structured-data";

export const metadata = pageMetadata({
  title: `${SITE_NAME} — Make room for your next big win`,
  description:
    "A clearer workspace for your accounts, deal pipeline and team. Track relationships, understand your forecast and keep work moving with Relvista.",
  path: "/",
  image: "/landing-share-card.png",
});

export default async function LandingPage() {
  // The public page needs session state, never tenant data. All demo records
  // are explicitly fictional and interactions stay in local component state.
  const { userId } = await auth();
  return (
    <>
      <Landing signedIn={userId !== null} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(landingPageJsonLd(LANDING_FEATURES)).replace(
            /</g,
            "\\u003c",
          ),
        }}
      />
    </>
  );
}
