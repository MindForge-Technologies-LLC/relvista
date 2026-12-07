import "server-only";
import type { Provider } from "./providers";
import type { MailboxOperation } from "@/lib/mailbox-operations";
async function write(
  url: string,
  token: string,
  method: string,
  body: unknown,
  etag?: string,
) {
  const response = await fetch(url, {
    method,
    redirect: "error",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(etag ? { "If-Match": etag } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    if (method === "DELETE" && response.status === 404) return {};
    throw Error(
      response.status === 412
        ? "Calendar event changed at provider"
        : "Provider did not confirm operation",
    );
  }
  return response.status === 204 || response.status === 202
    ? {}
    : await response.json();
}
// Fold encoded words on Unicode boundaries and MIME body lines at 76 columns.
// Long UTF-8 subjects must not produce a single oversized RFC 2047 word.
function encodedSubject(subject: string) {
  const chunks: string[] = [];
  let chunk = "";
  for (const character of subject) {
    if (Buffer.byteLength(chunk + character) > 42) {
      chunks.push(chunk);
      chunk = "";
    }
    chunk += character;
  }
  if (chunk) chunks.push(chunk);
  return chunks
    .map((value) => `=?UTF-8?B?${Buffer.from(value).toString("base64")}?=`)
    .join("\r\n ");
}
/** Called once per durable operation. On ambiguous transport outcomes the
 * caller records uncertainty instead of guessing that retrying a send is safe. */
export async function performProviderWrite(
  provider: Provider,
  token: string,
  operation: MailboxOperation,
  operationId: string,
  externalId?: string,
) {
  if (operation.kind === "send") {
    if (provider === "google") {
      // No From header: Gmail fills it with the authorised account. Reading
      // the address from users.getProfile needs a Gmail read scope, which
      // gmail.send alone does not grant.
      const message = [
        `To: ${operation.to}`,
        `Subject: ${encodedSubject(operation.subject)}`,
        `MIME-Version: 1.0`,
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
        "",
        Buffer.from(operation.body)
          .toString("base64")
          .match(/.{1,76}/g)!
          .join("\r\n"),
      ].join("\r\n");
      const result = await write(
        "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
        token,
        "POST",
        { raw: Buffer.from(message).toString("base64url") },
      );
      return String(result.id ?? "accepted");
    }
    await write("https://graph.microsoft.com/v1.0/me/sendMail", token, "POST", {
      message: {
        subject: operation.subject,
        body: { contentType: "Text", content: operation.body },
        toRecipients: [{ emailAddress: { address: operation.to } }],
      },
      saveToSentItems: true,
    });
    return "accepted";
  }
  const base =
    provider === "google"
      ? "https://www.googleapis.com/calendar/v3/calendars/primary/events"
      : "https://graph.microsoft.com/v1.0/me/events";
  const endpoint =
    operation.kind === "create_event"
      ? base
      : `${base}/${encodeURIComponent(externalId!)}`;
  if (operation.kind === "delete_event") {
    await write(endpoint, token, "DELETE", undefined, operation.etag);
    return externalId!;
  }
  const body =
    provider === "google"
      ? {
          summary: operation.subject,
          start: { dateTime: operation.start },
          end: { dateTime: operation.end },
          ...(operation.kind === "create_event"
            ? { id: operationId.replace(/-/g, "") }
            : {}),
        }
      : {
          subject: operation.subject,
          start: {
            dateTime: operation.start.replace(/Z$/, ""),
            timeZone: "UTC",
          },
          end: { dateTime: operation.end.replace(/Z$/, ""), timeZone: "UTC" },
          ...(operation.kind === "create_event"
            ? { transactionId: operationId }
            : {}),
        };
  const result = await write(
    endpoint,
    token,
    operation.kind === "create_event" ? "POST" : "PATCH",
    body,
    operation.kind === "update_event" ? operation.etag : undefined,
  );
  return String(result.id ?? externalId);
}
