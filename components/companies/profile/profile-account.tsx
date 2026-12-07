import Asset from "@/components/_ui/asset";
import Button from "@/components/_ui/button";
import SegmentBar from "@/components/_common/segment-bar";
import type { PersonAccount } from "@/lib/db/people";
import { formatMoney } from "@/lib/companies";

type ProfileAccountProps = {
  account: PersonAccount;
  onOpen: () => void;
};

export default function ProfileAccount({ account, onOpen }: ProfileAccountProps) {
  // Reads "4 open deals · Enterprise", or just the count for an account with
  // no segment set — rather than a dangling separator.
  const subtitle = [
    `${account.openDeals} open deal${account.openDeals === 1 ? "" : "s"}`,
    account.segment,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <li>
      <Button
        variant="item"
        size="md"
        onClick={onOpen}
        aria-label={`Open ${account.name} details`}
        className="items-center px-2 py-2"
      >
        <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-lg shadow-[0px_0px_0px_1px_var(--border)]">
          {account.logoUrl ? (
            <Asset
              type="image"
              src={account.logoUrl}
              alt=""
              width={1}
              height={1}
              fit="contain"
              className="size-4"
            />
          ) : (
            <span className="caption-style text-soft">
              {account.name.slice(0, 1)}
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate">{account.name}</span>
          <span className="caption-style text-subtle truncate">{subtitle}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1.5 tabular-nums">
          <span className="flex items-center gap-1">
            <span className="text-muted-foreground">$</span>
            {formatMoney(Math.round(account.pipelineValueMinor / 100))}
          </span>
          <SegmentBar percent={account.winProbability} className="w-[60px]" />
        </span>
      </Button>
    </li>
  );
}
