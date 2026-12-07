import Avatar from "@/components/_ui/avatar";
import Button from "@/components/_ui/button";
import type { NotificationRow } from "@/lib/db/notifications";
import { ago } from "@/lib/time";
import { cn } from "@/lib/utils";

type NotificationItemProps = {
  notification: NotificationRow;
  onSelect: () => void;
};

function CompanyMark({
  name,
  className,
}: {
  name: string | null;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "bg-muted flex shrink-0 items-center justify-center overflow-hidden shadow-[0px_0px_0px_1px_var(--border)]",
        className,
      )}
    >
      <span className="caption-style text-soft">{name?.slice(0, 1) ?? "?"}</span>
    </span>
  );
}

export default function NotificationItem({
  notification,
  onSelect,
}: NotificationItemProps) {
  const { unread, actorName, actorAvatar, companyName } = notification;

  return (
    <li className="relative">
      <Button
        variant="item"
        size="none"
        onClick={onSelect}
        data-unread={unread}
        className="data-[unread=true]:bg-secondary p-3 data-[unread=true]:hover:bg-[var(--hover-surface)]"
      >
        <span className="relative mt-px shrink-0">
          {actorAvatar ? (
            <>
              <Avatar src={actorAvatar} alt="" className="size-8" />
              <CompanyMark
                name={companyName}
                className="ring-popover absolute -right-1 -bottom-1 size-4 rounded-[5px] ring-2"
              />
            </>
          ) : (
            <CompanyMark name={companyName} className="size-8 rounded-lg" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-2 pr-4">
          <span className="p-style text-soft block">
            {actorName && (
              <span className="text-foreground font-medium">{actorName} </span>
            )}
            {notification.message}
          </span>
          {notification.quote && (
            <span className="p-style border-line-strong text-soft block rounded-lg bg-secondary border px-3 py-2">
              {notification.quote}
            </span>
          )}
          <span className="caption-style text-subtle flex items-center gap-1.5">
            {ago(notification.createdAt)}
            {companyName && (
              <>
                <span aria-hidden className="bg-subtle size-0.5 rounded-full" />
                {companyName}
              </>
            )}
          </span>
        </span>
        {unread && <span className="sr-only">Unread</span>}
      </Button>
      {unread && (
        <span
          aria-hidden
          className="bg-danger pointer-events-none absolute top-4 right-3 size-1.5 rounded-full"
        />
      )}
    </li>
  );
}
