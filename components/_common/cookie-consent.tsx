"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import Button from "@/components/_ui/button";
import { GA_MEASUREMENT_ID } from "@/lib/analytics";

/**
 * Google Analytics 4 on Relvista's public pages, loaded only after the visitor
 * accepts. Never inside a workspace: page paths there name customers' records,
 * and that is workspace data we process for customers (privacy page §3), not
 * ours to send to Google. PUBLIC_PATHS is the whole list; a new marketing page
 * is untracked until it is added.
 *
 * ## Why opt-in, and why nothing loads before the click
 *
 * GA sets first-party cookies (`_ga`, `_ga_<id>`) that identify a browser for
 * up to two years. For UK and EU visitors that needs consent *before* it
 * happens, and /privacy promises no tracking cookies without it. Google's
 * Consent Mode can run gtag.js with storage "denied" and still send cookieless
 * pings, but that is still a request to Google carrying the visitor's IP before
 * any choice was made. So the stricter reading: gtag.js is not even requested
 * until "Accept" is pressed.
 *
 * ## Only where the law asks first
 *
 * Opt-in is required in the UK, the EU/EEA and Switzerland (PECR, the
 * ePrivacy Directive and the Swiss FADP), and Google's EU user consent
 * policy requires it there too. Elsewhere, US state laws among them, the
 * duty is to let people opt out. So /api/consent-region answers one yes/no
 * from the country Cloudflare attaches to the request: yes shows the banner
 * and waits; no loads GA straight away, and "Cookie settings" in the footer
 * is the opt-out. An unknown country, a failed request or local development
 * all count as yes — the safe default is to ask.
 *
 * The choice is kept in localStorage under CONSENT_KEY. Storing a refusal is
 * strictly necessary (otherwise the banner returns on every page), so it needs
 * no consent of its own. "Cookie settings" in the footer reopens the banner;
 * withdrawing deletes the GA cookies, because withdrawal has to be as easy as
 * giving consent.
 */

const PUBLIC_PATHS = new Set([
  "/",
  "/pricing",
  "/how-it-works",
  "/security",
  "/privacy",
  "/terms",
  "/guides",
  "/guides/spreadsheet-to-crm",
  "/guides/weekly-sales-pipeline-review",
]);

const CONSENT_KEY = "relvista-analytics-consent";
const OPEN_EVENT = "relvista:open-cookie-settings";
const CHANGE_EVENT = "relvista:cookie-choice";
type Choice = "granted" | "denied";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

// Fallback for browsers that refuse storage, so the banner does not reappear
// straight after a click.
let sessionChoice: Choice | null = null;

// One request per page load, shared by every caller.
let regionCheck: Promise<boolean> | null = null;
function consentRequired() {
  regionCheck ??= fetch("/api/consent-region", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { consentRequired: true }))
    .then((d: { consentRequired?: unknown }) => d.consentRequired !== false)
    .catch(() => true);
  return regionCheck;
}

function readChoice(): Choice | null {
  try {
    const value = localStorage.getItem(CONSENT_KEY);
    if (value === "granted" || value === "denied") return value;
  } catch {
    // Storage blocked: fall through to this page view's choice.
  }
  return sessionChoice;
}

function loadGoogleAnalytics(id: string) {
  if (window.gtag) return;
  window.dataLayer = window.dataLayer ?? [];
  // gtag must push the arguments object itself, not an array copy.
  window.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  window.gtag("consent", "default", {
    analytics_storage: "granted",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  window.gtag("js", new Date());
  // Page views are sent by hand, on public paths only (see CookieConsent):
  // gtag's automatic ones would follow a visitor into the workspace.
  window.gtag("config", id, {
    allow_google_signals: false,
    send_page_view: false,
  });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(script);
}

function clearGoogleAnalyticsCookies() {
  const host = location.hostname;
  const domains = [
    "",
    host,
    `.${host}`,
    `.${host.split(".").slice(-2).join(".")}`,
  ];
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0].trim();
    if (!name.startsWith("_ga")) continue;
    for (const domain of domains)
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ""}`;
  }
}

/** Opens the banner again, from the footer link. */
export function openCookieSettings() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export default function CookieConsent() {
  const id = GA_MEASUREMENT_ID;
  // "unknown" on the server, so the banner is never in server-rendered HTML
  // and a visitor who already chose never sees it flash.
  const choice = useSyncExternalStore(
    subscribe,
    readChoice,
    () => "unknown" as const,
  );
  const [reopened, setReopened] = useState(false);
  // null until the region check answers; only asked when no choice is stored.
  const [needsConsent, setNeedsConsent] = useState<boolean | null>(null);
  const pathname = usePathname();
  const isPublic = PUBLIC_PATHS.has(pathname);

  useEffect(() => {
    if (!id || choice !== null || !isPublic) return;
    let live = true;
    consentRequired().then((required) => live && setNeedsConsent(required));
    return () => {
      live = false;
    };
  }, [id, choice, isPublic]);

  // An explicit Accept, or no choice yet where opt-out is the rule.
  const allowed =
    choice === "granted" || (choice === null && needsConsent === false);

  useEffect(() => {
    if (!id || !allowed || !isPublic) return;
    loadGoogleAnalytics(id);
    window.gtag!("event", "page_view", {
      page_location: location.origin + pathname,
      page_title: document.title,
    });
  }, [id, allowed, isPublic, pathname]);

  useEffect(() => {
    const reopen = () => setReopened(true);
    window.addEventListener(OPEN_EVENT, reopen);
    return () => window.removeEventListener(OPEN_EVENT, reopen);
  }, []);

  if (!id || !isPublic || !(reopened || (choice === null && needsConsent)))
    return null;

  const decide = (choice: Choice) => {
    sessionChoice = choice;
    try {
      localStorage.setItem(CONSENT_KEY, choice);
    } catch {
      // Private mode: the choice is not remembered past this page view.
    }
    setReopened(false);
    window.dispatchEvent(new Event(CHANGE_EVENT));
    if (choice === "granted") loadGoogleAnalytics(id);
    else if (window.gtag) {
      // Withdrawn after accepting: stop storage now and drop what was set.
      window.gtag("consent", "update", { analytics_storage: "denied" });
      clearGoogleAnalyticsCookies();
    } else clearGoogleAnalyticsCookies();
  };

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Cookie preferences"
      className="bg-background ring-border fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-xl p-5 shadow-lg ring-1 sm:inset-x-auto sm:right-6 sm:bottom-6"
    >
      <p className="text-subtle text-sm leading-relaxed">
        May we use Google Analytics cookies to see how these pages are used?{" "}
        {needsConsent === false
          ? "You can turn them off here at any time."
          : "They are off unless you accept."}{" "}
        They are never used inside your workspace. Details are in our{" "}
        <Link
          href="/privacy"
          className="text-foreground underline underline-offset-2"
        >
          privacy policy
        </Link>
        .
      </p>
      <div className="mt-4 flex gap-2">
        {/* Same style for both: UK and EU guidance treats a louder Accept
            as nudging, which undermines the consent. */}
        <Button variant="secondary" size="md" onClick={() => decide("granted")}>
          Accept
        </Button>
        <Button variant="secondary" size="md" onClick={() => decide("denied")}>
          Decline
        </Button>
      </div>
    </div>
  );
}
