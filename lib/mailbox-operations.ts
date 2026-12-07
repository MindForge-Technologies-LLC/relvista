import { id, text } from "./validation";
export type MailboxOperation =
  | { kind: "send"; to: string; subject: string; body: string }
  | { kind: "create_event"; subject: string; start: string; end: string }
  | {
      kind: "update_event";
      itemId: number;
      etag: string;
      subject: string;
      start: string;
      end: string;
    }
  | { kind: "delete_event"; itemId: number; etag: string };
export function validMailboxOperation(v: MailboxOperation) {
  if (!v || typeof v !== "object") return false;
  if (v.kind === "send")
    return (
      text(v.to, 320, true) &&
      /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(v.to) &&
      text(v.subject, 200, true) &&
      !/[\r\n]/.test(v.subject) &&
      text(v.body, 20000, true)
    );
  if (!["create_event", "update_event", "delete_event"].includes(v.kind))
    return false;
  if (
    v.kind !== "create_event" &&
    (!id(v.itemId) || !text(v.etag, 1000, true) || /[\r\n]/.test(v.etag))
  )
    return false;
  if (v.kind === "delete_event") return true;
  return (
    text(v.subject, 200, true) &&
    typeof v.start === "string" &&
    typeof v.end === "string" &&
    /Z$/.test(v.start) &&
    /Z$/.test(v.end) &&
    Number.isFinite(Date.parse(v.start)) &&
    Number.isFinite(Date.parse(v.end)) &&
    Date.parse(v.end) > Date.parse(v.start)
  );
}
