import SegmentBar from "@/components/_common/segment-bar";
import type { CompanyDetail } from "@/lib/db/company-detail";
import { formatMoney } from "@/lib/companies";

type PipelineHealthProps = {
  detail: CompanyDetail;
};

/**
 * Where this account's open money actually sits.
 *
 * It used to be three bars labelled Discovery, Evaluation and Procurement at
 * `winProbability * 0.372`, `* 0.651` and `* 0.372` — the headline number
 * restated three times, under stage names no workspace has. The first and
 * third were the same multiplier, so two of the three bars were always
 * identical and nobody noticed for as long as the data was fictional.
 *
 * Each bar is now a real stage of a real pipeline, filled by that stage's
 * share of the account's open value. Shares, not probabilities: the question
 * a pipeline-health panel answers is how exposed the forecast is, and a
 * single $2m deal in Negotiation and six $5k ones in Discovery are opposite
 * answers that a per-stage percentage would show identically.
 */

/*
 * Tone from the stage's own probability, not its position. "Closed Lost is
 * not the last stage on every team's board" is already why `outcome` is a
 * column; the same caution applies to colouring by order.
 */
function toneFor(probability: number) {
  if (probability < 34) return "danger" as const;
  if (probability < 67) return "warning" as const;
  return "success" as const;
}

export default function PipelineHealth({ detail }: PipelineHealthProps) {
  const { stages, openDeals, openValueMinor, winProbability } = detail;

  if (openDeals === 0) {
    return (
      <p className="caption-style text-soft">
        No open deals on this account, so there is no pipeline to read.
      </p>
    );
  }

  // Only worth naming the board when the account is on more than one.
  const pipelines = new Set(stages.map((stage) => stage.pipelineName));
  const showPipeline = pipelines.size > 1;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <span className="block text-[28px] leading-none font-semibold">
          {winProbability}%
        </span>
        <span className="caption-style text-soft block">
          Win probability across {openDeals}{" "}
          {openDeals === 1 ? "open deal" : "open deals"} worth $
          {formatMoney(Math.round(openValueMinor / 100))}, weighted by value
        </span>
      </div>
      <div className="flex flex-col gap-3">
        {stages.map((stage) => (
          <div key={stage.stageId} className="flex flex-col gap-2">
            <div className="caption-style flex items-center justify-between gap-3">
              <span className="min-w-0 truncate">
                {stage.name}
                {showPipeline && (
                  <span className="text-subtle"> · {stage.pipelineName}</span>
                )}
              </span>
              <span className="text-soft shrink-0">
                {stage.deals > 0 ? (
                  <>
                    {stage.deals} · ${formatMoney(Math.round(stage.valueMinor / 100))}
                  </>
                ) : (
                  "Empty"
                )}
              </span>
            </div>
            <SegmentBar
              percent={stage.sharePercent}
              segments={63}
              tone={toneFor(stage.probability)}
              size="compact"
              className="w-full"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
