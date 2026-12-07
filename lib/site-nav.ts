/**
 * The public pages a visitor can reach from the header of every public page
 * (the landing page and the PublicPage shell). One list, so the two headers
 * cannot drift apart. Added 30 Nov 2026: until then the landing header only
 * linked to sections of the landing page itself, and the other public pages
 * had no navigation at all beyond the logo and "Log in".
 */
export const SITE_NAV = [
  { href: "/pricing", label: "Pricing" },
  { href: "/how-it-works", label: "How it works" },
  { href: "/security", label: "Security" },
  { href: "/guides", label: "Guides" },
] as const;
