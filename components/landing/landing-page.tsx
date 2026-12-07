import Link from "next/link";
import GuideCursors from "./guide-cursors";
import Button from "@/components/_ui/button";
import DotField from "@/components/kokonutui/dot-field";
import { SITE_NAV } from "@/lib/site-nav";
import Tag from "@/components/_ui/tag";
import ThemeToggle from "@/components/_common/theme-toggle";
import CookieSettingsLink from "@/components/_common/cookie-settings-link";
import Logo from "@/public/assets/images/_common/logo.svg";
import { SITE_NAME } from "@/lib/seo";
import FeatureTable from "@/components/pricing/feature-table";
import PlanCards from "@/components/pricing/plan-cards";
import {
  ForecastGraphic,
  LandingMotion,
  ProductDemo,
  ShareButton,
} from "./landing-interactions";
import styles from "./landing.module.css";

export const LANDING_FEATURES = [
  "Accounts and contacts",
  "Deal pipelines and change history",
  "Weighted forecasts and slippage reports",
  "Team tasks and sprints",
  "Workspace roles and audit history",
  "CSV imports and account/contact exports",
];

const faqs = [
  {
    question: "Who is Relvista for?",
    answer:
      "Small B2B teams that manage relationships, sell projects or services, and want a clear view of their pipeline. Keep accounts, contacts, deals and team work in one workspace without starting from a blank spreadsheet.",
  },
  {
    question: "Can I bring my existing data?",
    answer:
      "Yes. Import accounts, contacts and deals from CSV, with a preview before saving. Export accounts and contacts as CSV, or take the whole workspace — accounts, contacts, deals, tasks, activity and history — as a single JSON file at any time.",
  },
  {
    question: "Can my team work together?",
    answer:
      "Invite colleagues, assign owners, organize teams and plan separate team sprints. Workspace roles include owner, admin, member and viewer. Teams share workspace visibility; they are not separate private spaces. A task that falls due emails whoever owns it, so a follow-up does not depend on somebody remembering to open the board.",
  },
  {
    question: "Does it connect to my email or calendar?",
    answer:
      "Yes, one person at a time. Each member connects their own Google or Microsoft account, and what it reads stays private to them until they choose to share a message or meeting into an account's history — a connected mailbox is not a shared inbox. Sending mail and editing calendar events need a second, separate authorization. Setting this up needs an administrator to register the connection with Google or Microsoft first.",
  },
  {
    question: "How do I get started?",
    answer:
      "Create an account and workspace, then add or import your companies and deals. Every workspace starts with a 14-day free trial of Premium, with no card needed, then stays on the Free plan for up to three editors unless you subscribe. Subscribe whenever you are ready — the rest of the trial carries over, so subscribing early costs nothing.",
  },
];

export default function Landing({ signedIn }: { signedIn: boolean }) {
  const href = signedIn ? "/companies" : "/sign-up";
  const action = signedIn ? "Open workspace" : "Get started";
  return (
    <div className={styles.landing}>
      <Link href="#main" className={styles.skip}>
        Skip to content
      </Link>
      <header className={styles.header}>
        <nav aria-label="Main navigation" className={styles.nav}>
          <Link
            href="/"
            aria-label={`${SITE_NAME} home`}
            className={styles.brand}
          >
            <Logo aria-hidden className="size-9" />
            <span>
              {SITE_NAME}
            </span>
          </Link>
          <div className={styles.navLinks}>
            {/* Product stays an anchor on this page; the rest are the public
                pages, from the same list as every other public header. */}
            <Link href="#product">Product</Link>
            {SITE_NAV.map((item) => (
              <Link key={item.href} href={item.href}>
                {item.label}
              </Link>
            ))}
          </div>
          <div className={styles.navActions}>
            <ThemeToggle />
            {!signedIn && (
              <Button variant="ghost" href="/sign-in" className={styles.signIn}>
                Log in
              </Button>
            )}
            <Button href={href} variant="primary" className={styles.navCta}>
              {action}
              <span aria-hidden>↗</span>
            </Button>
          </div>
        </nav>
      </header>
      <LandingMotion>
        <main id="main">
          <section className={styles.hero}>
            <div className={styles.heroAtmosphere} aria-hidden>
              <div className={styles.orbit} />
              <div className={styles.orbitTwo} />
            </div>
            <div className={styles.heroContent}>
              <GuideCursors />
              <Link href="#product" className={styles.announcement}>
                <span className={styles.liveDot} />A little clarity. A lot of
                possibility.<span aria-hidden>↗</span>
              </Link>
              <h1>
                Make room for
                <br />
                your next <span>big win.</span>
              </h1>
              <p className={styles.heroDescription}>
                Good relationships deserve a better workspace.
                <br className={styles.desktopBreak} /> Bring your accounts,
                pipeline and team into focus.
              </p>
              <div className={styles.heroActions}>
                <Button variant="primary" href={href} className={styles.cta}>
                  {action}
                  <span aria-hidden>↗</span>
                </Button>
                <Button
                  variant="secondary"
                  href="#product"
                  className={styles.cta}
                >
                  <span className={styles.playIcon} aria-hidden>
                    ▶
                  </span>
                  Explore the product
                </Button>
              </div>
              <p className={styles.heroNote}>
                Your relationships. Your pipeline. A clearer way forward.
              </p>
            </div>
            <div className={styles.productFrame} id="product">
              <div className={styles.previewLabel}>
                <span>LESS BUSYWORK. MORE BIG PICTURE.</span>
                <span>01 / THE WORKSPACE</span>
              </div>
              <ProductDemo workspaceHref={href} />
            </div>
          </section>
          <section className={styles.audience} aria-label="Designed for">
            <p>
              For the people building
              <br />
              <strong>what comes next.</strong>
            </p>
            <div>
              <span>Independent studios</span>
              <span>Software agencies</span>
              <span>Consultancies</span>
              <span>Growing sales teams</span>
            </div>
          </section>
          <section id="workflow" className={styles.section}>
            <div className={styles.sectionHeading} data-reveal>
              <div>
                <p className={styles.eyebrow}>A CLEARER WAY TO WORK</p>
                <h2>
                  Keep the relationship.
                  <br />
                  <span>Lose the scattered tabs.</span>
                </h2>
              </div>
              <p>
                From the first conversation to the next opportunity, give your
                team one place to see where things stand.
              </p>
            </div>
            <div className={styles.featureGrid}>
              <article
                className={`${styles.feature} ${styles.relationships}`}
                data-reveal
              >
                <div className={styles.featureText}>
                  <span className={styles.featureNumber}>
                    01 / RELATIONSHIPS
                  </span>
                  <h3>
                    Every account.
                    <br />A little more context.
                  </h3>
                  <p>
                    People, pipeline and activity history, together. Pick up the
                    relationship where your team left off.
                  </p>
                </div>
                <div
                  className={styles.relationshipVisual}
                  aria-label="Illustrative account overview"
                >
                  <div className={styles.profileTop}>
                    <div className={styles.profileLogo}>
                      f<span>◒</span>
                    </div>
                    <div>
                      <strong>Forma Studio</strong>
                      <span>Design & digital</span>
                    </div>
                    <Tag tone="green" className="text-[11px]">
                      Active
                    </Tag>
                  </div>
                  <div className={styles.profileStats}>
                    <div>
                      <span>Open pipeline</span>
                      <strong>$18,000</strong>
                    </div>
                    <div>
                      <span>Account owner</span>
                      <strong>Alex Morgan</strong>
                    </div>
                  </div>
                  <div className={styles.contactChip}>
                    <span className={styles.person}>J</span>
                    <div>
                      <strong>Jamie Chen</strong>
                      <span>Primary contact</span>
                    </div>
                    <span className={styles.contactLine} />
                  </div>
                  <p className={styles.sampleLabel}>Illustrative account</p>
                </div>
              </article>
              <article
                className={`${styles.feature} ${styles.forecasting}`}
                data-reveal
              >
                <div className={styles.featureText}>
                  <span className={styles.featureNumber}>02 / VISIBILITY</span>
                  <h3>
                    See the opportunity.
                    <br />
                    And the uncertainty.
                  </h3>
                  <p>
                    Weighted forecasts, slipped close dates and deal history.
                    See what moved before your next review.
                  </p>
                </div>
                <ForecastGraphic />
              </article>
              <article
                className={`${styles.feature} ${styles.teamFeature}`}
                data-reveal
              >
                <div className={styles.featureText}>
                  <span className={styles.featureNumber}>03 / TEAM WORK</span>
                  <h3>
                    Less “who’s on it?”
                    <br />
                    More moving forward.
                  </h3>
                  <p>
                    Assign tasks, set priorities and plan sprints for each team.
                    Make the work visible, from backlog to done.
                  </p>
                </div>
                <div className={styles.taskVisual}>
                  <div className={styles.taskHeading}>
                    <span className={styles.liveDot} />
                    <strong>This week</strong>
                    <Tag tone="purple" className="text-[11px]">
                      Sales team
                    </Tag>
                  </div>
                  {[
                    {
                      name: "Prepare the studio proposal",
                      status: "In progress",
                      tone: "purple" as const,
                      initial: "A",
                    },
                    {
                      name: "Review November pipeline",
                      status: "To do",
                      tone: "neutral" as const,
                      initial: "S",
                    },
                    {
                      name: "Update account contacts",
                      status: "Done",
                      tone: "green" as const,
                      initial: "J",
                    },
                  ].map((task, i) => (
                    <div className={styles.taskRow} key={task.name}>
                      <span className={styles.taskCheck}>
                        {i === 2 ? "✓" : ""}
                      </span>
                      <span>{task.name}</span>
                      <Tag tone={task.tone} className="text-[10px]">
                        {task.status}
                      </Tag>
                      <span className={styles.person}>{task.initial}</span>
                    </div>
                  ))}
                  <p className={styles.sampleLabel}>Illustrative team tasks</p>
                </div>
              </article>
            </div>
          </section>
          <section className={styles.manifesto} data-reveal>
            <div className={styles.manifestoArt} aria-hidden>
              {Array.from({ length: 13 }, (_, i) => (
                <span key={i} style={{ "--i": i } as React.CSSProperties} />
              ))}
            </div>
            <div className={styles.manifestoCopy}>
              <p className={styles.eyebrow}>
                BUILT AROUND THE WORK THAT MATTERS
              </p>
              <h2>
                Your next chapter
                <br />
                starts with a<br />
                <em>clearer picture.</em>
              </h2>
              <p>
                Know your accounts. Understand your pipeline.
                <br />
                Give your team the context to move forward.
              </p>
              <Button href={href} variant="primary" className={styles.cta}>
                {action}
                <span aria-hidden>↗</span>
              </Button>
            </div>
          </section>
          <section className={`${styles.section} ${styles.foundation}`}>
            <div className={styles.sectionHeading} data-reveal>
              <div>
                <p className={styles.eyebrow}>THOUGHTFUL BY DESIGN</p>
                <h2>
                  Simple on the surface.
                  <br />
                  <span>Considered underneath.</span>
                </h2>
              </div>
            </div>
            <div className={styles.foundationGrid}>
              {[
                {
                  symbol: "↗",
                  title: "Start with what you have",
                  body: "Bring accounts, contacts and deals from CSV. Preview your import before it becomes part of your workspace.",
                },
                {
                  symbol: "◎",
                  title: "The right people, the right role",
                  body: "Invite your team with admin, member or viewer access. Switch between workspaces without mixing accounts.",
                },
                {
                  symbol: "↶",
                  title: "Keep the story intact",
                  body: "See stage changes, close-date moves and account activity. Revisit the decisions behind today’s pipeline.",
                },
              ].map((item) => (
                <article key={item.title} data-reveal>
                  <span className={styles.foundationIcon} aria-hidden>
                    {item.symbol}
                  </span>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>
          </section>
          {/*
            Free, Standard and Premium, read from lib/pricing.ts so the
            figures and plan marks on this page cannot drift from what
            Checkout charges and the server enforces.
          */}
          <section id="pricing" className={`${styles.section} ${styles.pricing}`}>
            <div className={styles.sectionHeading} data-reveal>
              <div>
                <p className={styles.eyebrow}>SIMPLE PRICING</p>
                <h2>
                  Start free.
                  <br />
                  <span>Grow when you need to.</span>
                </h2>
              </div>
              <p>
                Free for small teams, for good. Paid plans are per editor,
                and everyone who only needs to read the pipeline joins free.
              </p>
            </div>
            <div data-reveal>
              <PlanCards ctaHref={href} signedIn={signedIn} />
            </div>
            <div className={styles.priceCompare} data-reveal>
              <h3>Compare the plans</h3>
              <FeatureTable />
              <Link href="/pricing" className={styles.priceMore}>
                Work out your price
              </Link>
            </div>
            <p className={styles.priceFootnote}>
              Prices in US dollars, billed monthly. Tax is added at checkout
              where it applies. Cancel any time; your data stays readable and
              exportable.
            </p>
          </section>
          <section id="questions" className={`${styles.section} ${styles.faq}`}>
            <div data-reveal>
              <p className={styles.eyebrow}>A FEW GOOD QUESTIONS</p>
              <h2>Glad you asked.</h2>
              <p className={styles.faqIntro}>
                A clear picture of what’s here today.
              </p>
            </div>
            <div className={styles.questions}>
              {faqs.map((faq) => (
                <details key={faq.question} className={styles.question}>
                  <summary>
                    {faq.question}
                    <span aria-hidden>+</span>
                  </summary>
                  <p>{faq.answer}</p>
                </details>
              ))}
            </div>
          </section>
          <section className={`${styles.finalCta} isolate overflow-hidden`} data-reveal>
            {/* Kokonut UI "Dot Field" (MIT), 30 Nov 2026: a halftone field
                that ripples under the cursor, behind the last call to action
                only, in the muted text colour. Still for reduced motion. */}
            <DotField className="absolute inset-0 -z-10 min-h-0 bg-transparent text-muted-foreground/35 dark:bg-transparent dark:text-muted-foreground/35">
              {null}
            </DotField>
            <span className={styles.eyebrow}>
              LESS CHASING. MORE POSSIBILITY.
            </span>
            <h2>
              Let’s make
              <br />
              <span>good things happen.</span>
            </h2>
            <p>
              Your next great relationship starts somewhere.
              <br />
              Give it a place to grow.
            </p>
            <Button href={href} variant="primary" className={styles.cta}>
              {signedIn ? "Back to your workspace" : "Create your workspace"}
              <span aria-hidden>↗</span>
            </Button>
            <ShareButton />
          </section>
        </main>
      </LandingMotion>
      <footer className={styles.footer}>
        <div>
          <Link href="/" className={styles.brand}>
            <Logo aria-hidden className="size-8" />
            {SITE_NAME}
          </Link>
          <p>A little more clarity. A lot more possibility.</p>
        </div>
        <div className={styles.footerLinks}>
          <Link href="#product">Product</Link>
          <Link href="/pricing">Pricing</Link>
          <Link href="#questions">Questions</Link>
          <Link href="/security">Security</Link>
          <Link href="/how-it-works">How the numbers work</Link>
          <Link href="/guides/spreadsheet-to-crm">Spreadsheet to CRM</Link>
          <Link href="/guides/weekly-sales-pipeline-review">Weekly pipeline review</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <CookieSettingsLink className="text-inherit rounded-none font-normal hover:bg-transparent" />
          <Link href={signedIn ? "/companies" : "/sign-in"}>
            {signedIn ? "Workspace" : "Log in"}
          </Link>
        </div>
        <span className={styles.footerCredit}>Built by MindForge</span>
      </footer>
    </div>
  );
}
