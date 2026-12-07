"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Database,
  FileSpreadsheet,
  Sparkles,
  UserPlus,
} from "@/components/onboarding/icons";
import Button from "@/components/_ui/button";
import { Input } from "@/components/_ui/input";
import Logo from "@/public/assets/images/_common/logo.svg";
import {
  ONBOARDING_GOALS,
  ONBOARDING_ROLES,
  type OnboardingGoal,
  type OnboardingRole,
} from "@/lib/onboarding";
import {
  completeOnboardingAction,
  saveWelcomeWorkspaceAction,
} from "@/app/actions/onboarding";
import { loadSampleDataAction } from "@/app/actions/sample-data";
import { createInvitationAction } from "@/app/actions/invitations";
import { cn } from "@/lib/utils";

/**
 * The welcome flow: one question per screen, a few seconds each.
 *
 * ## Shape
 *
 * Five steps — hello, workspace, focus, data, team — and a finish. Only the
 * workspace's creator (its owner) sees this flow: app/welcome/page.tsx and
 * the (app) layout send everyone else, invited members included, straight
 * into the product, because they join a workspace that is already set up.
 * The shorter `canManage === false` path is kept for that reason only as a
 * fallback and is not reached today.
 *
 * Every step but the first can be skipped, and nothing here is required to
 * use the product: the only write that has to happen is the last one, which
 * records that the flow was seen so the `(app)` layout stops sending people
 * here. Everything else goes through the same server actions the rest of the
 * app uses, with the same permission and billing checks.
 *
 * ## Why "data" offers sample data first
 *
 * An empty CRM teaches nothing. The sample pipeline is the existing,
 * removable one (`lib/db/sample-data.ts`): flagged `is_sample`, announced on
 * every screen that shows it, and removed in one action from Settings.
 */

type StepKey = "hello" | "workspace" | "focus" | "data" | "team" | "done";

const ease = [0.22, 1, 0.36, 1] as const;

export default function WelcomeFlow({
  firstName,
  workspaceName,
  canManage,
  workspaceEmpty,
  initialGoal,
  initialRole,
}: {
  firstName: string;
  workspaceName: string;
  canManage: boolean;
  workspaceEmpty: boolean;
  initialGoal: OnboardingGoal | null;
  initialRole: OnboardingRole | null;
}) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const steps = useMemo<StepKey[]>(
    () =>
      canManage
        ? ["hello", "workspace", "focus", "data", "team", "done"]
        : ["hello", "focus", "done"],
    [canManage],
  );
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const step = steps[index];

  const [name, setName] = useState(workspaceName);
  const [goal, setGoal] = useState<OnboardingGoal | null>(initialGoal);
  const [role, setRole] = useState<OnboardingRole | null>(initialRole);
  const [dataChoice, setDataChoice] = useState<"sample" | "import" | "empty" | null>(null);
  const [sampleLoaded, setSampleLoaded] = useState(false);
  const [email, setEmail] = useState("");
  const [invites, setInvites] = useState<{ email: string; link: string }[]>([]);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function go(delta: number) {
    setError(null);
    setDirection(delta);
    setIndex((i) => Math.min(Math.max(i + delta, 0), steps.length - 1));
  }

  function run(work: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setError(null);
    start(async () => {
      try {
        const result = await work();
        if (!result.ok) return setError(result.error ?? "That did not work.");
        after?.();
      } catch {
        setError("That did not work. Check your connection and try again.");
      }
    });
  }

  function next() {
    if (step === "workspace") {
      if (name.trim() === workspaceName) return go(1);
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
      return run(() => saveWelcomeWorkspaceAction(name, zone), () => go(1));
    }
    if (step === "data" && dataChoice === "sample" && !sampleLoaded && workspaceEmpty) {
      return run(loadSampleDataAction, () => {
        setSampleLoaded(true);
        go(1);
      });
    }
    go(1);
  }

  function finish(destination: string) {
    run(
      () => completeOnboardingAction(goal, role),
      () => router.push(destination),
    );
  }

  function invite() {
    const address = email.trim();
    if (!address) return;
    run(
      async () => {
        const result = await createInvitationAction(address, "member");
        if (result.ok)
          setInvites((list) => [
            ...list,
            { email: address, link: `${window.location.origin}${result.path}` },
          ]);
        return result;
      },
      () => setEmail(""),
    );
  }

  // Enter continues on every step except where Enter belongs to an input
  // with its own meaning (the invite field adds an address).
  const nextRef = useRef(next);
  useEffect(() => {
    nextRef.current = next;
  });
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (event.key !== "Enter" || pending) return;
      if (target?.closest("[data-enter-local]")) return;
      if (step === "done") return;
      event.preventDefault();
      nextRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, pending]);

  const goalHref = ONBOARDING_GOALS.find((g) => g.key === goal)?.href ?? "/companies";
  const progress = index / (steps.length - 1);

  return (
    <div className="bg-background text-foreground relative flex min-h-dvh flex-col overflow-hidden">
      {/* Top bar: mark, progress, skip */}
      <header className="relative z-10 flex items-center gap-4 px-5 py-4 sm:px-8">
        <Logo aria-hidden className="size-8 shrink-0 overflow-visible" />
        <span className="text-[15px] font-medium tracking-[-0.01em]">Relvista</span>
        <div
          className="bg-muted ml-4 hidden h-1 max-w-56 flex-1 overflow-hidden rounded-full sm:block"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={steps.length - 1}
          aria-valuenow={index}
          aria-label="Setup progress"
        >
          <motion.div
            className="bg-primary h-full rounded-full"
            initial={false}
            animate={{ width: `${Math.max(progress, 0.04) * 100}%` }}
            transition={{ duration: reduce ? 0 : 0.5, ease }}
          />
        </div>
        {step !== "done" && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            disabled={pending}
            onClick={() => finish("/companies")}
          >
            Skip setup
          </Button>
        )}
      </header>

      <main className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-5 pb-10 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <AnimatePresence mode="wait" custom={direction} initial={false}>
            <motion.section
              key={step}
              custom={direction}
              initial={reduce ? { opacity: 0 } : { opacity: 0, x: 40 * direction, filter: "blur(6px)" }}
              animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, x: -40 * direction, filter: "blur(6px)" }}
              transition={{ duration: reduce ? 0.15 : 0.45, ease }}
              aria-live="polite"
            >
              {step === "hello" && (
                <Panel
                  eyebrow="Welcome"
                  title={`Hi ${firstName}, let's get your pipeline moving.`}
                  body={
                    canManage
                      ? "Four quick questions and you will be looking at a working CRM. Every one can be skipped and changed later."
                      : `You have joined ${workspaceName}. One quick question, then a short checklist to find your way around.`
                  }
                />
              )}

              {step === "workspace" && (
                <Panel
                  eyebrow="Step 1 · Workspace"
                  title="What should we call your workspace?"
                  body="Usually your company or team. Your time zone is set from this browser so due dates and reports line up."
                >
                  <Input
                    autoFocus
                    value={name}
                    maxLength={200}
                    onChange={(e) => setName(e.target.value)}
                    aria-label="Workspace name"
                    className="h-12 max-w-md text-[17px]"
                  />
                </Panel>
              )}

              {step === "focus" && (
                <Panel
                  eyebrow={canManage ? "Step 2 · Focus" : "Your focus"}
                  title="What do you want Relvista to do for you first?"
                  body="We will open the right screen at the end, and the checklist will start there."
                >
                  <div className="grid max-w-xl gap-2 sm:grid-cols-2">
                    {ONBOARDING_GOALS.map((g) => (
                      <Choice
                        key={g.key}
                        selected={goal === g.key}
                        onClick={() => setGoal(g.key)}
                        title={g.label}
                        detail={g.detail}
                      />
                    ))}
                  </div>
                  <p className="text-subtle mt-6 mb-2 text-[13px]">And your role</p>
                  <div className="flex flex-wrap gap-2">
                    {ONBOARDING_ROLES.map((r) => (
                      <Button
                        key={r.key}
                        size="md"
                        variant={role === r.key ? "primary" : "secondary"}
                        aria-pressed={role === r.key}
                        onClick={() => setRole(r.key)}
                      >
                        {role === r.key && <Check className="size-3.5" aria-hidden />}
                        {r.label}
                      </Button>
                    ))}
                  </div>
                </Panel>
              )}

              {step === "data" && (
                <Panel
                  eyebrow="Step 3 · Data"
                  title="How do you want to start?"
                  body="You can do all three over time. This only decides what you see first."
                >
                  <div className="grid max-w-xl gap-2">
                    <Choice
                      selected={dataChoice === "sample"}
                      onClick={() => setDataChoice("sample")}
                      icon={<Sparkles className="size-4" aria-hidden />}
                      title="Explore with a sample pipeline"
                      detail={
                        workspaceEmpty
                          ? "Five fictional accounts with deals, contacts and tasks. Clearly labelled, removed in one click from Settings."
                          : "Your workspace already has accounts, so the sample is not offered here."
                      }
                      disabled={!workspaceEmpty}
                    />
                    <Choice
                      selected={dataChoice === "import"}
                      onClick={() => setDataChoice("import")}
                      icon={<FileSpreadsheet className="size-4" aria-hidden />}
                      title="Import a spreadsheet"
                      detail="Bring companies, contacts or deals from a CSV. The import button is on the Companies screen."
                    />
                    <Choice
                      selected={dataChoice === "empty"}
                      onClick={() => setDataChoice("empty")}
                      icon={<Database className="size-4" aria-hidden />}
                      title="Start from a clean slate"
                      detail="Add your first account by hand. Takes under a minute."
                    />
                  </div>
                </Panel>
              )}

              {step === "team" && (
                <Panel
                  eyebrow="Step 4 · Team"
                  title="Who else works your pipeline?"
                  body="Invite them as editors. Each invitation is a link you can send any way you like; it works once and expires on its own."
                >
                  <form
                    data-enter-local
                    className="flex max-w-md gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      invite();
                    }}
                  >
                    <Input
                      type="email"
                      value={email}
                      placeholder="teammate@company.com"
                      onChange={(e) => setEmail(e.target.value)}
                      aria-label="Teammate email"
                      className="h-11"
                    />
                    <Button type="submit" size="md" variant="secondary" disabled={pending || !email.trim()}>
                      <UserPlus className="size-4" aria-hidden />
                      Invite
                    </Button>
                  </form>
                  {invites.length > 0 && (
                    <ul className="mt-4 grid max-w-md gap-2">
                      {invites.map((i) => (
                        <motion.li
                          key={i.link}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="border-border bg-card flex items-center gap-3 rounded-xl border px-3 py-2 text-[13px]"
                        >
                          <Check className="text-primary size-4 shrink-0" aria-hidden />
                          <span className="min-w-0 flex-1 truncate">{i.email}</span>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              void navigator.clipboard?.writeText(i.link);
                              setCopied(i.link);
                            }}
                          >
                            <Copy className="size-3.5" aria-hidden />
                            {copied === i.link ? "Copied" : "Copy link"}
                          </Button>
                        </motion.li>
                      ))}
                    </ul>
                  )}
                </Panel>
              )}

              {step === "done" && (
                <Panel
                  eyebrow="All set"
                  title="Your workspace is ready."
                  body={
                    sampleLoaded
                      ? "The sample pipeline is loaded, so every screen has something real-looking to show. A checklist in the corner walks you through the five things that make Relvista useful."
                      : "A checklist in the corner walks you through the five things that make Relvista useful. It ticks itself off as you go."
                  }
                >
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="md"
                      variant="primary"
                      className="h-11 px-5"
                      disabled={pending}
                      onClick={() =>
                        finish(dataChoice === "import" || dataChoice === "empty" ? "/companies" : goalHref)
                      }
                    >
                      Open Relvista
                      <ArrowRight className="size-4" aria-hidden />
                    </Button>
                  </div>
                </Panel>
              )}
            </motion.section>
          </AnimatePresence>

          {error && (
            <p role="alert" className="text-destructive mt-4 text-[13px]">
              {error}
            </p>
          )}

          {step !== "done" && (
            <div className="mt-10 flex items-center gap-2">
              {index > 0 && (
                <Button variant="ghost" size="md" disabled={pending} onClick={() => go(-1)}>
                  <ArrowLeft className="size-4" aria-hidden />
                  Back
                </Button>
              )}
              <Button variant="primary" size="md" className="h-11 px-5" disabled={pending} onClick={next}>
                {pending ? "Saving…" : index === 0 ? "Let's go" : "Continue"}
                <ArrowRight className="size-4" aria-hidden />
              </Button>
              {index > 0 && (
                <span className="text-subtle ml-2 hidden text-[12px] sm:inline">
                  or press Enter
                </span>
              )}
            </div>
          )}
        </div>

        <PipelinePreview step={step} name={name} reduce={Boolean(reduce)} />
      </main>
    </div>
  );
}

function Panel({
  eyebrow,
  title,
  body,
  children,
}: {
  eyebrow: string;
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  return (
    <div>
      <p className="text-primary text-[13px] font-medium">{eyebrow}</p>
      <h1 className="mt-3 max-w-xl text-[clamp(28px,4.2vw,44px)] leading-[1.08] font-medium tracking-[-0.03em] text-balance">
        {title}
      </h1>
      <p className="text-subtle mt-4 max-w-lg text-[15px] leading-relaxed">{body}</p>
      {children && <div className="mt-8">{children}</div>}
    </div>
  );
}

function Choice({
  selected,
  onClick,
  title,
  detail,
  icon,
  disabled,
}: {
  selected: boolean;
  onClick: () => void;
  title: string;
  detail: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <Button
      variant="item"
      size="none"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "border-border bg-card relative rounded-xl border p-4 transition-[border-color,box-shadow]",
        selected && "border-primary shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_18%,transparent)]",
      )}
    >
      {icon && (
        <span className="bg-muted text-foreground mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium">{title}</span>
        <span className="text-subtle mt-1 block text-[13px] leading-snug">{detail}</span>
      </span>
      <span
        className={cn(
          "grid size-5 shrink-0 place-items-center rounded-full border transition-colors",
          selected ? "border-primary bg-primary text-primary-foreground" : "border-border",
        )}
        aria-hidden
      >
        {selected && <Check className="size-3" />}
      </span>
    </Button>
  );
}

/**
 * The right-hand side: a small, live-looking pipeline that reacts to the
 * flow — the workspace name appears on it as it is typed, and on the last
 * step a deal slides into "Won". Decorative (aria-hidden): every fact the
 * person needs is in the text on the left. The figures are illustrative and
 * labelled as such, never presented as anybody's data.
 */
function PipelinePreview({ step, name, reduce }: { step: StepKey; name: string; reduce: boolean }) {
  const won = step === "done";
  const stages = [
    { label: "Qualified", deals: [{ t: "Northwind", v: "$12k" }, { t: "Bluebird", v: "$4k" }] },
    { label: "Proposal", deals: won ? [] : [{ t: "Acme Co", v: "$18k" }] },
    { label: "Won", deals: won ? [{ t: "Acme Co", v: "$18k" }] : [] },
  ];
  return (
    <div aria-hidden className="hidden lg:block">
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 20, rotate: -1 }}
        animate={{ opacity: 1, y: 0, rotate: 0 }}
        transition={{ duration: 0.7, ease }}
        className="border-border bg-card relative rounded-2xl border p-5 shadow-[0_30px_60px_-30px_rgba(0,0,0,0.35)]"
      >
        <div className="mb-4 flex items-center gap-2">
          <span className="bg-primary size-2 rounded-full" />
          <span className="truncate text-[13px] font-medium">{name.trim() || "Your workspace"}</span>
          <span className="text-subtle ml-auto text-[11px]">Illustration</span>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {stages.map((s) => (
            <div key={s.label} className="bg-muted/60 min-h-48 rounded-xl p-2.5">
              <p className="text-subtle mb-2 text-[11px] font-medium">{s.label}</p>
              <div className="grid gap-2">
                <AnimatePresence>
                  {s.deals.map((d) => (
                    <motion.div
                      key={d.t}
                      layoutId={reduce ? undefined : `deal-${d.t}`}
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.6, ease }}
                      className={cn(
                        "bg-background border-border rounded-lg border p-2.5 text-[12px]",
                        s.label === "Won" && "border-primary",
                      )}
                    >
                      <p className="font-medium">{d.t}</p>
                      <p className="text-subtle mt-1 tabular-nums">{d.v}</p>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </div>
          ))}
        </div>
        <AnimatePresence>
          {won && (
            <motion.p
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduce ? 0 : 0.5 }}
              className="text-primary mt-4 flex items-center gap-1.5 text-[13px] font-medium"
            >
              <Check className="size-4" /> Deal won. That is the whole idea.
            </motion.p>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
