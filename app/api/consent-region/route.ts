/**
 * Whether this visitor's country requires opt-in before analytics cookies:
 * the UK, the EU/EEA and Switzerland. Read by the cookie banner
 * (components/_common/cookie-consent.tsx).
 *
 * The country comes from Cloudflare's CF-IPCountry header on the request; it
 * is not stored, logged or returned — only the yes/no is. A missing or
 * unknown value ("XX", Tor's "T1", local development) answers yes, because
 * asking someone who did not need asking costs a click, and not asking
 * someone who did is the breach.
 */
const OPT_IN = new Set([
  // EU
  "AT",
  "BE",
  "BG",
  "HR",
  "CY",
  "CZ",
  "DK",
  "EE",
  "FI",
  "FR",
  "DE",
  "GR",
  "HU",
  "IE",
  "IT",
  "LV",
  "LT",
  "LU",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SK",
  "SI",
  "ES",
  "SE",
  // EEA, UK, Switzerland
  "IS",
  "LI",
  "NO",
  "GB",
  "CH",
]);

export function GET(request: Request) {
  const country = (request.headers.get("cf-ipcountry") ?? "").toUpperCase();
  const consentRequired =
    !/^[A-Z]{2}$/.test(country) || country === "XX" || OPT_IN.has(country);
  return Response.json(
    { consentRequired },
    // Per visitor, so never cached by a browser or a CDN for anyone else.
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
