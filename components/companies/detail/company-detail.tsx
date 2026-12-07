"use client";

import CustomFields from "@/components/_common/custom-fields";
import { useEffect, useState } from "react";
import FavoriteButton from "@/components/_common/favorite-button";
import RecordProfile from "@/components/_common/record-profile";
import Attachments from "@/components/_common/attachments";
import Asset from "@/components/_ui/asset";
import Avatar from "@/components/_ui/avatar";
import Button from "@/components/_ui/button";
import Tag from "@/components/_ui/tag";
import { ScrollArea } from "@/components/_ui/scroll-area";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/_ui/sheet";
import FilterMenu from "@/components/_common/filter-menu";
import DetailSection from "./detail-section";
import PipelineHealth from "./pipeline-health";
import ActivityTrend from "./activity-trend";
import ScoreCard from "./score-card";
import { SCORE_CARDS } from "./score-cards";
import { tagTone } from "@/data/companies";
import {
  loadCompanyDetailAction,
  saveCompanyScoresAction,
} from "@/app/actions/companies";
import type { CompanyDetail as CompanyDetailData } from "@/lib/db/company-detail";
import type { CompanyScore, ScoreKind } from "@/lib/db/scores";
import { useCompaniesStore } from "@/stores/companies-store";
import type { Member } from "@/lib/db/org";
import EditCompanyDialog from "./edit-company-dialog";
import TasksSection from "./tasks-section";
import BuildingIcon from "@/public/assets/images/companies/detail/building.svg";
import XIcon from "@/public/assets/images/companies/detail/x.svg";
import MailIcon from "@/public/assets/images/companies/detail/mail-04.svg";

/*
 * The windows this panel reports over. The server accepts these three and
 * nothing else — see `loadCompanyDetailAction` — so the values here are days
 * rather than the labels they used to be, which were compared as strings and
 * never reached anything that could read them.
 */
const WINDOW_OPTIONS = [
  { value: "7", label: "Last 7 Days" },
  { value: "30", label: "Last 30 Days" },
  { value: "90", label: "Last 90 Days" },
];

export default function CompanyDetail({
  members,
  canEdit,
}: {
  members: Member[];
  /** False for a viewer. The task actions re-check it server-side. */
  canEdit: boolean;
}) {
  const detailId = useCompaniesStore((state) => state.detailId);
  const detailOpen = useCompaniesStore((state) => state.detailOpen);
  const companies = useCompaniesStore((state) => state.companies);
  const closeDetail = useCompaniesStore((state) => state.closeDetail);
  const openProfile = useCompaniesStore((state) => state.openProfile);
  const [trendWindow, setTrendWindow] = useState("30");
  const [editOpen, setEditOpen] = useState(false);

  const company = companies.find((item) => item.id === detailId);

  /*
   * The figures, keyed by what they answer.
   *
   * Same shape as the profile panel, for the same two reasons: setting a
   * loading flag in an effect body is what `react-hooks/set-state-in-effect`
   * exists to stop, and a result that carries its own key cannot be painted
   * under a different account or a different window. Changing the window
   * leaves the previous numbers on screen until the next ones land, rather
   * than blanking the panel on every click.
   */
  const key = `${detailId}:${trendWindow}`;
  const [loaded, setLoaded] = useState<{
    key: string;
    detail: CompanyDetailData | null;
    scores: CompanyScore[];
    history: CompanyScore[];
    starred: boolean;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    if (!detailOpen || !detailId) return;

    let active = true;
    const requested = `${detailId}:${trendWindow}`;

    loadCompanyDetailAction(Number(detailId), Number(trendWindow)).then(
      (result) => {
        if (!active) return;
        setLoaded({
          key: requested,
          detail: result.ok ? result.detail : null,
          scores: result.ok ? result.scores : [],
          history: result.ok ? result.history : [],
          starred: result.ok ? result.starred : false,
          error: result.ok ? null : result.error,
        });
      },
    );

    return () => {
      active = false;
    };
  }, [detailOpen, detailId, trendWindow]);

  const current = loaded?.key === key ? loaded : null;
  const detail = current?.detail ?? null;
  const detailError = current?.error ?? null;
  const loading = detailOpen && current === null;

  /*
   * The scores keep the window out of their key: they do not depend on it,
   * and re-reading them under `current` would blank the three cards for a
   * moment every time somebody changed the activity window.
   */
  const scores = loaded?.key.startsWith(`${detailId}:`) ? loaded.scores : [];
  const scored = new Map(scores.map((score) => [score.kind, score]));

  /*
   * Superseded scores, bucketed by kind. The table is insert-only precisely
   * so a score that changed can be read back, and until now the panel threw
   * that away — it showed the newest row per kind and nothing else.
   */
  const history = loaded?.key.startsWith(`${detailId}:`) ? loaded.history : [];
  const earlier = new Map<ScoreKind, CompanyScore[]>();
  for (const score of history) {
    const list = earlier.get(score.kind);
    if (list) list.push(score);
    else earlier.set(score.kind, [score]);
  }

  /*
   * Unsaved edits, held beside the saved values rather than copied over
   * them in an effect.
   *
   * A card shows its draft if there is one and the saved score otherwise,
   * so nothing has to be synchronised when the panel opens on a different
   * account — the id on the draft stops it being painted under the wrong
   * company, which a plain `useState(savedValue)` would not.
   */
  type Draft = { stars: number; verdict: string };
  const [edits, setEdits] = useState<{
    companyId: string | null;
    values: Partial<Record<ScoreKind, Draft>>;
  }>({ companyId: null, values: {} });

  const drafts = edits.companyId === detailId ? edits.values : {};

  function cardValue(kind: ScoreKind): Draft {
    const draft = drafts[kind];
    if (draft) return draft;
    const saved = scored.get(kind);
    return { stars: saved?.stars ?? 0, verdict: saved?.verdict ?? "" };
  }

  function editCard(kind: ScoreKind, change: Partial<Draft>) {
    setEdits((previous) => {
      const values = previous.companyId === detailId ? previous.values : {};
      /*
       * Built from `previous` rather than from `cardValue`, so two edits to
       * one card in the same tick — a star and a keystroke — compose instead
       * of the second discarding the first.
       */
      const saved = scored.get(kind);
      const base = values[kind] ?? {
        stars: saved?.stars ?? 0,
        verdict: saved?.verdict ?? "",
      };

      return {
        companyId: detailId,
        values: { ...values, [kind]: { ...base, ...change } },
      };
    });
  }

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  async function saveScores() {
    if (!detailId) return;

    setSaving(true);
    const result = await saveCompanyScoresAction(
      Number(detailId),
      SCORE_CARDS.map((card) => {
        const value = cardValue(card.kind);
        return {
          kind: card.kind,
          stars: value.stars,
          verdict: value.verdict.trim() || null,
        };
      }),
    );
    setSaving(false);

    if (!result.ok) {
      // Left open: the edits are still in the panel and still unsaved.
      setSaveError(result.error);
      return;
    }

    setSaveError(null);
    setEdits({ companyId: null, values: {} });
    setLoaded((previous) =>
      previous ? { ...previous, scores: result.scores } : previous,
    );
    closeDetail();
  }

  return (
    <Sheet
      open={detailOpen && company !== undefined}
      onOpenChange={(open) => !open && closeDetail()}
    >
      <SheetContent side="right" className="sm:w-[560px] sm:max-w-[560px]">
        <SheetHeader>
          <div className="flex items-center gap-2">
            <BuildingIcon aria-hidden className="text-icon size-3.5" />
            <SheetTitle>Companies Detail</SheetTitle>
          </div>
          <SheetDescription className="sr-only">
            Account summary, pipeline health, activity and score cards
          </SheetDescription>
          {/*
            Editing lives here rather than on the row: this panel is already
            how somebody opens an account, and a pencil on every row of a
            five-hundred-row table is five hundred controls for something
            done occasionally.
          */}
          {company && (
            <Button
              variant="secondary"
              size="sm"
              className="ml-auto"
              onClick={() => setEditOpen(true)}
            >
              Edit
            </Button>
          )}

          <SheetClose asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="-mr-1"
              aria-label="Close details"
            >
              <XIcon aria-hidden className="text-foreground size-4" />
            </Button>
          </SheetClose>
        </SheetHeader>

        {/*
          Keyed on the account so opening a different one seeds the form with
          that account's values instead of keeping the last one's.
        */}
        {company && (
          <EditCompanyDialog
            key={company.id}
            open={editOpen}
            onOpenChange={setEditOpen}
            company={company}
            members={members}
          />
        )}

        {company && (
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex items-start gap-3 p-5 shadow-[inset_0_-1px_0_var(--line-strong)]">
              <span className="bg-muted flex size-[50px] shrink-0 items-center justify-center rounded-[12.5px] shadow-[0px_6.25px_6.25px_0px_var(--overlay-shadow),0px_0px_0px_1.563px_#232323]">
                {company.logo ? (
                  <Asset
                    type="image"
                    src={company.logo}
                    alt={`${company.name} logo`}
                    width={1}
                    height={1}
                    fit="contain"
                    className="size-8"
                  />
                ) : (
                  <span className="h2-style text-soft">
                    {company.name.slice(0, 1)}
                  </span>
                )}
              </span>
              <div className="flex min-w-0 flex-col gap-3">
                <h2 className="truncate">{company.name}</h2>
                {loaded?.key === `${detailId}:${trendWindow}` && (
                  <FavoriteButton
                    key={`${company.id}-${loaded.starred}`}
                    kind="company"
                    id={Number(company.id)}
                    on={loaded.starred}
                    label={company.name}
                  />
                )}
                <div className="flex flex-wrap items-center gap-[3px]">
                  {company.tags.map((tag) => (
                    <Tag key={tag} tone={tagTone(tag)} size="sm">
                      {tag}
                    </Tag>
                  ))}
                </div>
              </div>
            </div>

            <DetailSection title="Account summary">
              {/*
                The real owner, or the absence of one.

                This read `ownerByName(company.owner)` — a fixture lookup that
                fell back to the first of nineteen invented people whenever the
                name did not match, so an unowned account was shown as Sarah
                Nguyen with a derived email and a phone number generated from
                an array index. There is no phone column, so there is no phone
                line.
              */}
              <div className="lead-style flex flex-wrap items-center gap-x-4 gap-y-3">
                {company.ownerId ? (
                  <Button
                    variant="ghost"
                    size="none"
                    onClick={() => openProfile(company.ownerId!)}
                    aria-label={`Open ${company.owner} profile`}
                    className="lead-style text-foreground -mx-1.5 gap-1.5 px-1.5 py-1 font-medium"
                  >
                    <Avatar
                      src={company.ownerAvatar}
                      alt=""
                      name={company.owner}
                    />
                    {company.owner}
                  </Button>
                ) : (
                  <span className="text-subtle flex items-center gap-1.5">
                    No account owner
                  </span>
                )}
                {company.ownerEmail && (
                  <a
                    href={`mailto:${company.ownerEmail}`}
                    className="hover:text-soft ease-power3-in-out flex items-center gap-1 transition-colors duration-150"
                  >
                    <MailIcon aria-hidden className="text-soft size-3" />
                    {company.ownerEmail}
                  </a>
                )}
              </div>
            </DetailSection>

            <DetailSection title="Pipeline health">
              {detail ? (
                <PipelineHealth detail={detail} />
              ) : (
                <p className="caption-style text-soft">
                  {loading ? "Reading the pipeline…" : detailError}
                </p>
              )}
            </DetailSection>

            <DetailSection
              title="Activity trend"
              action={
                <FilterMenu
                  value={trendWindow}
                  options={WINDOW_OPTIONS}
                  onChange={setTrendWindow}
                  align="end"
                />
              }
            >
              {detail ? (
                <ActivityTrend detail={detail} />
              ) : (
                <p className="caption-style text-soft">
                  {loading ? "Counting activity…" : detailError}
                </p>
              )}
            </DetailSection>

            {/*
              No window selector here any more.

              A score is the team's current read on an account, not a count
              over a period — "Last 30 Days" had nothing to filter and
              filtered nothing. What it was standing in for is on each card:
              who scored it and when.
            */}
            {/*
              Tasks sit above the score card because they are the part of
              this panel somebody acts on. The task figure in the activity
              numbers above has described this list since the panel was
              built, with nothing to click through to.
            */}
            {company && (
              <DetailSection title="Profile">
                <RecordProfile
                  key={company.id}
                  kind="company"
                  id={Number(company.id)}
                  canEdit={canEdit}
                />
              </DetailSection>
            )}
            {company && (
              <DetailSection title="Files">
                <Attachments
                  key={company.id}
                  kind="company"
                  id={Number(company.id)}
                  canEdit={canEdit}
                />
              </DetailSection>
            )}
            {company && (
              <DetailSection title="Custom fields">
                <CustomFields
                  key={company.id}
                  entity="companies"
                  record={Number(company.id)}
                  canEdit={canEdit}
                />
              </DetailSection>
            )}
            <DetailSection title="Tasks">
              {detailId && (
                <TasksSection
                  key={detailId}
                  companyId={detailId}
                  members={members}
                  canEdit={canEdit}
                />
              )}
            </DetailSection>

            <DetailSection title="Score card" className="gap-3 shadow-none">
              <div className="flex flex-col gap-2">
                {SCORE_CARDS.map((card) => {
                  const value = cardValue(card.kind);
                  const saved = scored.get(card.kind);

                  return (
                    <ScoreCard
                      key={card.kind}
                      title={card.title}
                      description={card.description}
                      stars={value.stars}
                      verdict={value.verdict}
                      reviewerName={saved?.reviewerName ?? null}
                      reviewerAvatar={saved?.reviewerAvatar ?? null}
                      scoredAt={saved?.scoredAt ?? null}
                      earlier={earlier.get(card.kind) ?? []}
                      readOnly={saving}
                      onStars={(stars) => editCard(card.kind, { stars })}
                      onVerdict={(verdict) => editCard(card.kind, { verdict })}
                    />
                  );
                })}
              </div>
            </DetailSection>
          </ScrollArea>
        )}

        <SheetFooter>
          {saveError ? (
            <span role="alert" className="caption-style text-danger">
              {saveError}
            </span>
          ) : (
            <Button
              variant="link"
              size="none"
              href="/help"
              className="lead-style"
            >
              Need help? Ask us.
            </Button>
          )}
          <div className="flex items-center gap-2">
            <SheetClose asChild>
              <Button variant="subtle" size="sm">
                Cancel
              </Button>
            </SheetClose>
            {/*
              This used to call `closeDetail` and nothing else — a primary
              button labelled Save that saved. It writes the three score
              cards now, which are the only editable things in the panel.
            */}
            <Button
              variant="primary"
              size="sm"
              onClick={saveScores}
              disabled={saving || !company}
            >
              {saving ? "Saving…" : "Save Update"}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
