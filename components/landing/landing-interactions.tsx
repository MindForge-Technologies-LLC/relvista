"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Button from "@/components/_ui/button";
import Tag from "@/components/_ui/tag";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/_ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/_ui/dialog";
import BoardCard from "@/components/_common/board/board-card";
import BoardColumn from "@/components/_common/board/board-column";
import { BoardColumns } from "@/components/_common/board/board-layout";
import styles from "./landing.module.css";

/** Progressive enhancement: SSR content stays visible without JavaScript.
 * Only off-screen elements are armed for a reveal; reduced motion bypasses it.
 */
export function LandingMotion({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const elements =
      root.current?.querySelectorAll<HTMLElement>("[data-reveal]") ?? [];
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            (entry.target as HTMLElement).dataset.visible = "true";
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 },
    );
    const revealAll = () => {
      if (query.matches) {
        elements.forEach((element) => {
          element.dataset.visible = "true";
        });
        observer.disconnect();
      }
    };
    if (!query.matches)
      elements.forEach((element) => {
        if (element.getBoundingClientRect().top > innerHeight) {
          element.dataset.animated = "true";
          observer.observe(element);
        }
      });
    query.addEventListener("change", revealAll);
    return () => {
      observer.disconnect();
      query.removeEventListener("change", revealAll);
    };
  }, []);
  return <div ref={root}>{children}</div>;
}

const stages = [
  { id: 0, name: "Discovery", dot: "bg-(--tag-blue-text)" },
  { id: 1, name: "Proposal", dot: "bg-(--tag-purple-text)" },
  { id: 2, name: "Negotiation", dot: "bg-(--tag-orange-text)" },
  { id: 3, name: "Won", dot: "bg-trend" },
];
const initialDeals = [
  {
    id: 1,
    title: "Website & brand refresh",
    company: "Forma Studio",
    value: 18000,
    stage: 0,
    owner: "Alex",
    initial: "A",
    date: "Nov 27",
  },
  {
    id: 2,
    title: "Customer portal",
    company: "Northstar",
    value: 32000,
    stage: 0,
    owner: "Sam",
    initial: "S",
    date: "Dec 04",
  },
  {
    id: 3,
    title: "Growth partnership",
    company: "Layers",
    value: 24000,
    stage: 1,
    owner: "Alex",
    initial: "A",
    date: "Nov 20",
  },
  {
    id: 4,
    title: "Commerce platform",
    company: "Orbit Works",
    value: 46000,
    stage: 2,
    owner: "Jo",
    initial: "J",
    date: "Nov 24",
  },
  {
    id: 5,
    title: "Product discovery",
    company: "Goodkind",
    value: 12000,
    stage: 3,
    owner: "Sam",
    initial: "S",
    date: "Nov 10",
  },
];
type DemoDeal = (typeof initialDeals)[number];
const money = (value: number) => `$${value.toLocaleString("en-US")}`;

export function ForecastGraphic() {
  return (
    <div className={styles.forecastGraphic}>
      <div className={styles.chartHeading}>
        <div>
          <span className={styles.smallLabel}>Weighted pipeline</span>
          <strong>$114,200</strong>
        </div>
        <Tag tone="green" className="text-[11px]">
          Sample forecast
        </Tag>
      </div>
      <div
        className={styles.chart}
        role="img"
        aria-label="Illustrative monthly weighted pipeline: October 42,000 dollars, November 58,000, December 76,000, January 91,000, February 105,000, March 114,200."
      >
        {[42, 58, 76, 91, 105, 114.2].map((value, i) => (
          <div className={styles.chartColumn} key={i}>
            <div
              className={styles.chartBar}
              style={{
                height: `${value / 1.2}%`,
                animationDelay: `${i * 80}ms`,
              }}
            />
            <span>{["Oct", "Nov", "Dec", "Jan", "Feb", "Mar"][i]}</span>
          </div>
        ))}
      </div>
      <div className={styles.chartLegend}>
        <span>
          <i />
          Weighted open pipeline
        </span>
        <span>Illustrative data · USD</span>
      </div>
    </div>
  );
}

export function ProductDemo({ workspaceHref }: { workspaceHref: string }) {
  const [deals, setDeals] = useState(initialDeals);
  const [dragging, setDragging] = useState<number | null>(null);
  const [selected, setSelected] = useState<DemoDeal | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [tab, setTab] = useState("pipeline");
  function move(id: number, stage: number) {
    const deal = deals.find((item) => item.id === id);
    setDeals((items) =>
      items.map((item) => (item.id === id ? { ...item, stage } : item)),
    );
    setDragging(null);
    setAnnouncement(
      `${deal?.title} moved to ${stages[stage].name}. Demo only; no workspace data changed.`,
    );
  }
  return (
    <div className={styles.demo}>
      {/* The board columns and cards are h3/h4 (shared with the real board),
          and this demo sits straight under the page's h1. Without an h2 here
          the outline skipped a level (site audit, 30 Nov 2026). */}
      <h2 className="sr-only">Interactive product preview</h2>
      <Tabs value={tab} onValueChange={setTab}>
        <div className={styles.demoToolbar}>
          <div className={styles.demoWorkspace}>
            <span className={styles.workspaceMark}>S</span>
            <strong>Studio workspace</strong>
            <span className={styles.demoBadge}>DEMO</span>
          </div>
          <TabsList aria-label="Explore the CRM" className={styles.demoTabs}>
            <TabsTrigger value="pipeline">Pipeline</TabsTrigger>
            <TabsTrigger value="accounts">Accounts</TabsTrigger>
            <TabsTrigger value="forecast">Forecast</TabsTrigger>
          </TabsList>
        </div>
        <div className={styles.demoSubhead}>
          <div>
            <span className={styles.liveDot} />
            <strong>
              {tab === "pipeline"
                ? "New business"
                : tab === "accounts"
                  ? "Your relationships"
                  : "The bigger picture"}
            </strong>
            <span className={styles.demoHint}>
              {tab === "pipeline"
                ? "Try moving a deal →"
                : "Explore with sample data"}
            </span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDeals(initialDeals);
              setAnnouncement("Demo reset.");
            }}
          >
            Reset demo ↺
          </Button>
        </div>
        <TabsContent value="pipeline" className={styles.boardViewport}>
          <BoardColumns>
            {stages.map((stage) => {
              const items = deals.filter((deal) => deal.stage === stage.id);
              return (
                <BoardColumn
                  key={stage.id}
                  title={stage.name}
                  count={items.length}
                  dotClass={stage.dot}
                  summary={money(
                    items.reduce((total, deal) => total + deal.value, 0),
                  )}
                  canMove
                  draggingId={dragging}
                  itemIds={items.map((deal) => deal.id)}
                  onMove={(id) => move(id, stage.id)}
                  addLabel=""
                  emptyLabel="Drop a deal here"
                >
                  {items.map((deal) => (
                    <div className={styles.demoCard} key={deal.id}>
                      <BoardCard
                        title={deal.title}
                        subtitle={deal.company}
                        destinations={stages}
                        currentId={deal.stage}
                        destinationLabel="stage"
                        canMove
                        moving={false}
                        onMove={(stageId) => move(deal.id, stageId)}
                        onOpen={() => setSelected(deal)}
                        onDragStart={(event) => {
                          event.dataTransfer.setData(
                            "text/plain",
                            String(deal.id),
                          );
                          setDragging(deal.id);
                        }}
                        onDragEnd={() => setDragging(null)}
                        footer={
                          <>
                            <span className={styles.cardDate}>{deal.date}</span>
                            <span className={styles.person} title={deal.owner}>
                              {deal.initial}
                            </span>
                          </>
                        }
                      >
                        <p className={styles.dealValue}>
                          {money(deal.value)}
                          <span>USD</span>
                        </p>
                      </BoardCard>
                    </div>
                  ))}
                </BoardColumn>
              );
            })}
          </BoardColumns>
        </TabsContent>
        <TabsContent value="accounts" className={styles.accountsDemo}>
          {initialDeals.slice(0, 4).map((deal, i) => (
            <Button
              key={deal.id}
              variant="item"
              className={styles.accountRow}
              onClick={() => setSelected(deal)}
            >
              <span className={styles.companyMonogram}>{deal.company[0]}</span>
              <span>
                <strong>{deal.company}</strong>
                <small>
                  {
                    [
                      "Design & digital",
                      "Software & technology",
                      "Strategy & growth",
                      "Commerce & retail",
                    ][i]
                  }
                </small>
              </span>
              <span className={styles.accountValue}>
                {money(deal.value)}
                <small>Pipeline value</small>
              </span>
              <Tag
                tone={i === 2 ? "amber" : "green"}
                className="hidden text-[11px] sm:inline-flex"
              >
                {i === 2 ? "Needs attention" : "Active"}
              </Tag>
            </Button>
          ))}
        </TabsContent>
        <TabsContent value="forecast" className={styles.forecastDemo}>
          <ForecastGraphic />
          <div className={styles.forecastCopy}>
            <Tag tone="purple" className="text-[11px]">
              Clarity over guesswork
            </Tag>
            <h3>
              A forecast with
              <br />
              the context attached.
            </h3>
            <p>
              Compare weighted pipeline with your targets. Keep overdue
              opportunities in view.
            </p>
            <Button
              variant="secondary"
              href={workspaceHref}
              className="mt-5 px-4 py-3"
            >
              Explore your workspace ↗
            </Button>
          </div>
        </TabsContent>
      </Tabs>
      <div className={styles.demoFoot}>
        <span>Interactive preview · fictional companies and values</span>
        <span>Built for your next chapter ↗</span>
      </div>
      <p className="sr-only" role="status">
        {announcement}
      </p>
      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selected?.title}</DialogTitle>
            <DialogDescription>
              Illustrative opportunity · {selected?.company}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5 p-6">
            <div className="flex items-center justify-between">
              <span className="text-subtle">Deal value</span>
              <strong>{selected && money(selected.value)} USD</strong>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-subtle">Owner</span>
              <span>{selected?.owner}</span>
            </div>
            <p className="text-subtle text-sm leading-relaxed">
              This preview uses fictional data. In your workspace, each deal
              keeps its owner, expected close date and change history together.
            </p>
            <Button
              href={workspaceHref}
              variant="primary"
              className="px-5 py-3"
            >
              Open your own workspace ↗
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function ShareButton() {
  const [message, setMessage] = useState("");
  async function share() {
    const url = new URL("/", window.location.origin).href;
    try {
      if (navigator.share)
        await navigator.share({
          title: "Relvista — Make room for your next big win",
          text: "A calmer workspace for accounts, deals and team work.",
          url,
        });
      else {
        await navigator.clipboard.writeText(url);
        setMessage("Link copied. Send it to your team.");
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setMessage(`Share this link: ${url}`);
    }
  }
  return (
    <div className={styles.share}>
      <Button variant="ghost" onClick={share} className="px-4 py-3">
        Share with your team ↗
      </Button>
      <p role="status">{message}</p>
    </div>
  );
}
