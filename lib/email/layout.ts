/**
 * The one look every system email shares: invitations, task reminders,
 * digests, reports, automations and billing notices.
 *
 * ## Why it is built this way
 *
 * - **Tables and inline styles**, because that is what Gmail, Outlook and
 *   Apple Mail render the same. No external CSS, no web fonts, no SVG (Gmail
 *   strips it): the mark is the 192px PNG the site already serves.
 * - **A plain-text twin, always.** Every email is sent as multipart with a
 *   text part generated from the same content, so spam filters see a normal
 *   message and text-only clients read a real email rather than "view in
 *   browser".
 * - **One action per email.** The button is the thing to do; everything else
 *   is context. That is what makes Clerk-style mail scannable.
 * - **No tracking pixels or redirected links.** Opens and clicks are off at
 *   Resend too; a CRM's own mail should not be the thing that leaks who read
 *   what.
 *
 * Sales-sequence emails do not use this. They are one person writing to
 * another and are sent as plain text deliberately (lib/db/sequences.ts).
 */

import { providerName } from "@/lib/company";

export type EmailContent = {
  /** Shown by inboxes after the subject. Keep it under ~90 characters. */
  preheader: string;
  heading: string;
  paragraphs: string[];
  /** Label/value pairs shown in a quiet box, e.g. due date or totals. */
  details?: [string, string][];
  cta?: { label: string; url: string };
  /** Small print under the button: why they got it, when a link expires. */
  footnote?: string;
};

const BRAND = "#4124FB";
const site = () =>
  (process.env.NEXT_PUBLIC_SITE_URL ?? "https://relvista.mindforgetech.net").replace(/\/$/, "");

function esc(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderEmail(content: EmailContent): { html: string; text: string } {
  const base = site();
  const font =
    "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

  const paragraphs = content.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:#3f3f46;">${esc(p)}</p>`,
    )
    .join("");

  const details = content.details?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 24px;background:#f8f8fa;border:1px solid #ececf1;border-radius:10px;">
        ${content.details
          .map(
            ([label, value], i) => `<tr>
          <td style="padding:${i === 0 ? "14px" : "8px"} 16px ${i === content.details!.length - 1 ? "14px" : "8px"};font-size:13px;color:#71717a;width:40%;">${esc(label)}</td>
          <td style="padding:${i === 0 ? "14px" : "8px"} 16px ${i === content.details!.length - 1 ? "14px" : "8px"};font-size:13px;color:#18181b;font-weight:600;text-align:right;">${esc(value)}</td>
        </tr>`,
          )
          .join("")}
      </table>`
    : "";

  const cta = content.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;">
        <tr><td style="border-radius:10px;background:${BRAND};">
          <a href="${esc(content.cta.url)}" target="_blank" style="display:inline-block;padding:12px 22px;font-family:${font};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:10px;">${esc(content.cta.label)}</a>
        </td></tr>
      </table>
      <p style="margin:0 0 16px;font-size:12px;line-height:18px;color:#a1a1aa;">Button not working? Paste this link into your browser:<br><a href="${esc(content.cta.url)}" style="color:#71717a;word-break:break-all;">${esc(content.cta.url)}</a></p>`
    : "";

  const footnote = content.footnote
    ? `<p style="margin:16px 0 0;padding-top:16px;border-top:1px solid #f0f0f3;font-size:12px;line-height:18px;color:#a1a1aa;">${esc(content.footnote)}</p>`
    : "";

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${esc(content.heading)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f6;font-family:${font};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(content.preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f6;">
  <tr><td align="center" style="padding:40px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
      <tr><td style="padding:0 4px 20px;">
        <a href="${base}" style="text-decoration:none;">
          <img src="${base}/assets/icon-192.png" width="36" height="36" alt="" style="display:inline-block;vertical-align:middle;border:0;border-radius:9px;">
          <span style="display:inline-block;vertical-align:middle;margin-left:10px;font-size:17px;font-weight:600;color:#18181b;letter-spacing:-0.01em;">Relvista</span>
        </a>
      </td></tr>
      <tr><td style="background:#ffffff;border:1px solid #ececf1;border-radius:16px;padding:36px 32px;">
        <h1 style="margin:0 0 16px;font-size:22px;line-height:30px;font-weight:600;color:#18181b;letter-spacing:-0.02em;">${esc(content.heading)}</h1>
        ${paragraphs}${details}${cta}${footnote}
      </td></tr>
      <tr><td style="padding:20px 8px 0;text-align:center;font-size:12px;line-height:18px;color:#a1a1aa;">
        Relvista · the CRM where every number adds up<br>
        ${esc(providerName())} · <a href="${base}" style="color:#a1a1aa;">${base.replace(/^https?:\/\//, "")}</a>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

  const text = [
    content.heading,
    "",
    ...content.paragraphs.flatMap((p) => [p, ""]),
    ...(content.details?.length
      ? [...content.details.map(([l, v]) => `${l}: ${v}`), ""]
      : []),
    ...(content.cta ? [`${content.cta.label}: ${content.cta.url}`, ""] : []),
    ...(content.footnote ? [content.footnote, ""] : []),
    "—",
    `Relvista · ${base}`,
  ].join("\n");

  return { html, text };
}

/**
 * What the outbox stores, sealed. Older rows hold bare text; this envelope
 * lets the sender tell them apart without a migration.
 */
export type SealedEmail = { v: 2; text: string; html?: string };

export function packEmail(text: string, html?: string) {
  return html ? JSON.stringify({ v: 2, text, html } satisfies SealedEmail) : text;
}

export function unpackEmail(payload: string): { text: string; html?: string } {
  if (payload.startsWith('{"v":2')) {
    try {
      const parsed = JSON.parse(payload) as SealedEmail;
      if (parsed.v === 2 && typeof parsed.text === "string")
        return { text: parsed.text, html: typeof parsed.html === "string" ? parsed.html : undefined };
    } catch {
      // Not an envelope after all: send it as the text it is.
    }
  }
  return { text: payload };
}
