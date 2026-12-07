import Link from "next/link";
import CookieSettingsLink from "@/components/_common/cookie-settings-link";
import ScrollIndex from "@/components/kokonutui/scroll-index";
import { KineticTextReveal } from "@/components/componentry/kinetic-text-reveal";
import { SiteHeader } from "@/components/public/site-header";

/**
 * The shell for the handful of public pages that are prose: security, how
 * the numbers work, privacy and terms. Kept deliberately plainer than the
 * landing page — these are read by someone deciding whether to trust the
 * product, often a buyer's procurement or IT person, and they want the
 * answer, not the motion.
 */

export const PUBLIC_PAGES = [
  { href: "/pricing", label: "Pricing" },
  { href: "/security", label: "Security" },
  { href: "/how-it-works", label: "How the numbers work" },
  { href: "/guides", label: "Guides" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
] as const;

export function PublicPage({
  title,
  intro,
  updated,
  wide = false,
  children,
}: {
  title: string;
  intro: React.ReactNode;
  updated?: string;
  /**
   * Pricing: plan cards, a calculator and two tables need the width. Prose
   * pages keep the reading measure and the section rail; a wide page drops
   * the rail, which only crowded the cards (30 Nov 2026).
   */
  wide?: boolean;
  children: React.ReactNode;
}) {
  const body = <div className={`flex flex-col ${wide ? "gap-16" : "gap-10"}`}>{children}</div>;
  return (
    <div className="bg-background text-foreground min-h-dvh">
      <SiteHeader />
      <main className={`mx-auto px-4 py-10 sm:px-6 sm:py-14 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
        <h1 className={`leading-tight font-medium ${wide ? "text-[34px] sm:text-[44px]" : "text-[28px] sm:text-[34px]"}`}>
          {title}
        </h1>
        <p className={`text-subtle mt-3 max-w-2xl leading-relaxed ${wide ? "text-[16px]" : "text-[15px]"}`}>
          {typeof intro === "string" ? (
            // Componentry "Kinetic Text Reveal" (MIT), 30 Nov 2026: the
            // intro rises in word by word, once. Pages that pass markup
            // (pricing, how it works) carry their own annotation instead.
            <KineticTextReveal text={intro} splitBy="words" direction="up" blur stagger={0.01} />
          ) : (
            intro
          )}
        </p>
        {updated && (
          <p className="text-subtle mt-2 text-[12px]">Last updated {updated}</p>
        )}
        {wide ? (
          <div className="mt-12">{body}</div>
        ) : (
          /*
            Kokonut UI "Scroll Index" (MIT), 30 Nov 2026: a rail with a tick
            per section heading that shows where the reader is and jumps on
            hover, click or drag. For the long prose pages only. Hidden on
            phones, where 3rem is too much width.
          */
          <ScrollIndex
            scroller="window"
            selector="h2"
            className="mt-10 grid-cols-1 sm:grid-cols-[minmax(0,1fr)_3rem] [&>nav]:hidden sm:[&>nav]:flex"
          >
            {body}
          </ScrollIndex>
        )}
      </main>
      <footer className="border-border border-t">
        <nav
          aria-label="About this product"
          className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 px-4 py-6 text-[13px] sm:px-6"
        >
          {PUBLIC_PAGES.map((page) => (
            <Link
              key={page.href}
              href={page.href}
              className="text-subtle hover:text-foreground transition-colors"
            >
              {page.label}
            </Link>
          ))}
          <CookieSettingsLink className="text-subtle hover:text-foreground rounded-none text-[13px] font-normal transition-colors hover:bg-transparent" />
        </nav>
      </footer>
    </div>
  );
}

export function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="text-[18px] font-medium">{title}</h2>
      <div className="text-subtle mt-3 flex flex-col gap-3 text-[14px] leading-relaxed [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4 [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-foreground [&_strong]:font-medium">
        {children}
      </div>
    </section>
  );
}

/*
 * Clause text with links.
 *
 * The terms and privacy notice are written as data — numbered clauses,
 * paragraphs and lists — so the wording can be read and reviewed as a
 * document rather than hunted for between tags. `[label](href)` inside a
 * string becomes a link; nothing else is interpreted, so no clause can
 * smuggle markup in.
 */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\]\([^)\s]+\))/g);
  return (
    <>
      {parts.map((part, i) => {
        const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
        if (!link) return part;
        const [, label, href] = link;
        return href!.startsWith("/") ? (
          <Link key={i} href={href!}>
            {label}
          </Link>
        ) : (
          <a key={i} href={href}>
            {label}
          </a>
        );
      })}
    </>
  );
}

/** A paragraph, or a list when the block is an array of items. */
export type Block = string | string[];

export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((block, i) =>
        Array.isArray(block) ? (
          <ul key={i}>
            {block.map((item) => (
              <li key={item}>
                <Rich text={item} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={i}>
            <Rich text={block} />
          </p>
        ),
      )}
    </>
  );
}
