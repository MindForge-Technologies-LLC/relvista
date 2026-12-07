import type { MetadataRoute } from "next";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/seo";

/**
 * Makes the web app installable from a phone's browser.
 *
 * This is the answer to "is there a mobile app?" that the product can
 * honestly give today. It is not a native app and does not pretend to be one:
 * there is no offline mode and no push. What it does is put the CRM on the
 * home screen with its own icon, open it without browser chrome, and start a
 * signed-in person on their accounts rather than on the marketing page — which
 * covers the case the roadmap actually describes, a rep checking the pipeline
 * between meetings.
 *
 * The colours are the dark theme's ground, so the splash screen and the status
 * bar match the first frame of the app instead of flashing white before it.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE_NAME,
    short_name: SITE_NAME,
    description: SITE_DESCRIPTION,
    // Signed-out visitors are redirected to sign in from here; signed-in ones
    // land on their accounts, which is where the sidebar's first link goes.
    start_url: "/companies",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#161616",
    theme_color: "#161616",
    categories: ["business", "productivity"],
    icons: [
      { src: "/assets/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/assets/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/assets/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      { name: "Weekly review", url: "/review" },
      { name: "Deals board", url: "/deals" },
      { name: "Tasks", url: "/tasks" },
    ],
  };
}
