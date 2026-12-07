import "server-only";
function hostnames() {
  return (process.env.TURNSTILE_HOSTNAMES ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
}
export function turnstileConfigured() {
  const hosts = hostnames();
  return (
    !!(
      process.env.TURNSTILE_SITE_KEY &&
      process.env.TURNSTILE_SECRET &&
      hosts.length
    ) &&
    !(
      process.env.NODE_ENV === "production" &&
      hosts.some((h) => ["localhost", "127.0.0.1", "::1"].includes(h))
    )
  );
}
/** Tokens are single-use. Verify on the server, including the specific surface
 * and approved frontend hostname; never trust request Origin as verification. */
export async function verifyLeadFormChallenge(token: unknown) {
  if (
    !turnstileConfigured() ||
    typeof token !== "string" ||
    !token ||
    token.length > 2048
  )
    return false;
  try {
    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          secret: process.env.TURNSTILE_SECRET!,
          response: token,
        }),
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!res.ok) return false;
    const result = await res.json();
    return (
      result?.success === true &&
      result.action === "lead_intake" &&
      hostnames().includes(result.hostname)
    );
  } catch {
    return false;
  }
}
