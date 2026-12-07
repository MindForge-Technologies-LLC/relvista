import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import type { Metadata } from "next";
import { Geist } from "next/font/google";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, pageMetadata } from "@/lib/seo";
import ScrollToTop from "@/components/_common/scroll-to-top";
import CookieConsent from "@/components/_common/cookie-consent";
import { SIDEBAR_WIDTH_SCRIPT } from "@/lib/sidebar";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  ...pageMetadata({
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    path: "/",
  }),
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={geist.variable}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            /*
              THEME_SCRIPT runs before the body paints: a theme applied after
              hydration is a flash of the wrong one on every cold load, and
              on a dark-first app that flash is white.
            */
            __html: `history.scrollRestoration="manual";${SIDEBAR_WIDTH_SCRIPT}${THEME_SCRIPT}`,
          }}
        />
      </head>
      <body className="relative z-0 font-sans antialiased">
        {/*
          Clerk's own screens — sign-in, sign-up, the account panel behind
          `UserButton` — read the same design tokens the rest of the app
          does, rather than arriving in Clerk's default palette. `appearance`
          is set once here so every Clerk surface inherits it.

          `afterSignOutUrl` lives on the provider rather than per button: it
          is no longer a prop on `UserButton` in this SDK. It points at the
          landing page: signing out and landing straight back on a sign-in
          form reads like the sign-out failed.
        */}
        <ClerkProvider appearance={{ theme: shadcn }} afterSignOutUrl="/">
          <ScrollToTop />
          {children}
          {/* Public pages only; see the component. */}
          <CookieConsent />
        </ClerkProvider>
      </body>
    </html>
  );
}
