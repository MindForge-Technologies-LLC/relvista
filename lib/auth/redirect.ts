/**
 * A `redirect_url` from the query string, or nothing.
 *
 * Clerk sends the user wherever this says after they sign in, which makes an
 * unchecked value an open redirect: `/sign-in?redirect_url=https://evil.test`
 * is a link that wears this application's domain and lands somewhere else,
 * with the user primed to have just typed a password. Phishing against a
 * sign-in page is exactly the use.
 *
 * So only a same-site path is allowed through:
 *
 *   /join/abc        kept
 *   //evil.test      rejected — a protocol-relative URL, not a path
 *   /\evil.test      rejected — some parsers read the backslash as a slash
 *   https://...      rejected
 *
 * Anything rejected simply returns undefined, and Clerk falls back to its
 * own default destination. There is nothing here worth erroring over.
 */
export function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) {
    return undefined;
  }
  if (!value.startsWith("/")) return undefined;
  if (value.startsWith("//") || value.startsWith("/\\")) return undefined;
  return value;
}
