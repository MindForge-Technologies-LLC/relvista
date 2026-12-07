import Avatar from "@/components/_ui/avatar";
import { cn } from "@/lib/utils";
import CalendarIcon from "@/public/assets/images/_common/calendar.svg";

/** Date and person row taken from DealCard; both boards use the same affordances. */
export default function BoardCardMeta({
  dateLabel,
  emptyLabel,
  overdue,
  person,
  avatar,
}: {
  dateLabel: string | null;
  emptyLabel: string;
  overdue: boolean;
  person: string | null;
  avatar?: string | null;
}) {
  return (
    <>
      {dateLabel ? (
        <span
          className={cn(
            "flex min-w-0 items-center gap-1 text-[12px]",
            overdue ? "text-danger" : "text-subtle",
          )}
        >
          <CalendarIcon aria-hidden className="size-3 shrink-0" />
          <span className="truncate">{dateLabel}</span>
        </span>
      ) : (
        <span className="text-faint text-[12px]">{emptyLabel}</span>
      )}
      {person && (
        <Avatar
          src={avatar}
          alt={person}
          name={person}
          className="size-[18px]"
        />
      )}
    </>
  );
}
