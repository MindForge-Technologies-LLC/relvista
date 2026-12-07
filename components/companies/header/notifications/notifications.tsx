"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/_ui/button";
import CountBadge from "@/components/_ui/count-badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/_ui/popover";
import { ScrollArea } from "@/components/_ui/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "@/components/_ui/tabs";
import NotificationItem from "./notification-item";
import { markNotificationsReadAction } from "@/app/actions/notifications";
import type { NotificationRow } from "@/lib/db/notifications";
import BellIcon from "@/public/assets/images/companies/header/bell.svg";

type Filter = "all" | "unread";

/**
 * The bell, from real events.
 *
 * It used to render five rows out of a fixture — identical for every user,
 * about companies no account contained — with read state in a client store
 * that forgot everything on reload. The rows are this organisation's
 * notifications now, and "read" is a row in `notification_reads` belonging to
 * this person, so clearing your bell does not clear a colleague's.
 *
 * Read state is held locally while the popover is open so a click responds
 * immediately, and written through the action behind it. The server's view
 * wins on the next navigation.
 */
export default function Notifications({
  notifications,
}: {
  notifications: NotificationRow[];
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [readLocally, setReadLocally] = useState<Set<number>>(new Set());
  const [, startTransition] = useTransition();
  const navigated = useRef(false);
  const router = useRouter();

  function isUnread(notification: NotificationRow) {
    return notification.unread && !readLocally.has(notification.id);
  }

  const unreadCount = notifications.filter(isUnread).length;
  const visible = notifications.filter(
    (notification) => filter === "all" || isUnread(notification),
  );

  function markRead(ids: number[]) {
    if (ids.length === 0) return;
    setReadLocally((current) => new Set([...current, ...ids]));
    startTransition(async () => {
      await markNotificationsReadAction(ids);
    });
  }

  function handleSelect(notification: NotificationRow) {
    markRead([notification.id]);
    if (notification.dealId) {
      navigated.current = true;
      setOpen(false);
      router.push("/deals");
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          size="icon"
          aria-label={
            unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"
          }
          className="data-[state=open]:bg-muted relative"
        >
          <BellIcon aria-hidden className="size-3.5" />
          {unreadCount > 0 && (
            <span
              aria-hidden
              className="bg-danger ring-secondary absolute top-[7px] right-[7px] size-1.5 rounded-full ring-2"
            />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[min(400px,calc(100vw-2rem))]"
        onCloseAutoFocus={(event) => {
          if (navigated.current) event.preventDefault();
          navigated.current = false;
        }}
      >
        <div className="flex h-14 items-center justify-between gap-2 px-4">
          <div className="flex items-center gap-2">
            <h2>Notifications</h2>
            {unreadCount > 0 && <CountBadge>{unreadCount}</CountBadge>}
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={unreadCount === 0}
            onClick={() => markRead(notifications.filter(isUnread).map((n) => n.id))}
            className="-mr-1.5"
          >
            Mark all as read
          </Button>
        </div>

        <Tabs value={filter} onValueChange={(value) => setFilter(value as Filter)}>
          <TabsList className="border-line-strong border-b px-4">
            <TabsTrigger value="all" className="py-3">
              All
            </TabsTrigger>
            <TabsTrigger value="unread" className="py-3">
              Unread
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {visible.length > 0 ? (
          <ScrollArea viewportClassName="max-h-[min(420px,60dvh)]">
            <ul className="flex flex-col gap-0.5 p-1.5">
              {visible.map((notification) => (
                <NotificationItem
                  key={notification.id}
                  notification={{ ...notification, unread: isUnread(notification) }}
                  onSelect={() => handleSelect(notification)}
                />
              ))}
            </ul>
          </ScrollArea>
        ) : (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <span className="bg-muted flex size-10 items-center justify-center rounded-full shadow-[0px_0px_0px_1px_var(--border)]">
              <BellIcon aria-hidden className="text-soft size-4" />
            </span>
            <span className="lead-style mt-1 block font-medium">
              {filter === "unread" ? "Nothing unread" : "Nothing yet"}
            </span>
            <span className="caption-style text-subtle block">
              {filter === "unread"
                ? "You’re all caught up."
                : "Deals closing and new accounts show up here."}
            </span>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
