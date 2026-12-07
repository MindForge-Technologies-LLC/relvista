"use client";

import { useEffect, useSyncExternalStore } from "react";
import Button from "@/components/_ui/button";
import {
  applyTheme,
  readStoredChoice,
  resolveTheme,
  storeChoice,
  type Theme,
} from "@/lib/theme";

/**
 * The light/dark switch.
 *
 * ## Why `useSyncExternalStore` and not state in an effect
 *
 * The theme lives in two places the server cannot see — localStorage and
 * the operating system — and is applied by an inline script before paint.
 * Reading that into `useState` inside an effect is the pattern
 * `react-hooks/set-state-in-effect` exists to stop: it renders once with a
 * wrong value and then corrects it. This subscribes to both sources
 * instead, returns `null` from the server snapshot so the first client
 * render matches the server, and resolves on the very next one.
 *
 * ## Why "system" is a state and not a third button
 *
 * Until somebody chooses, the operating system decides and keeps deciding —
 * switching the laptop to dark at sunset switches this too, through the
 * `matchMedia` listener below. The first click ends that and pins a choice,
 * which is what pressing a theme toggle means.
 */

const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);

  const query = window.matchMedia?.("(prefers-color-scheme: light)");
  query?.addEventListener("change", onChange);

  // Another tab switching the theme should switch this one.
  window.addEventListener("storage", onChange);

  return () => {
    listeners.delete(onChange);
    query?.removeEventListener("change", onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** A string, so React's Object.is comparison settles immediately. */
function getSnapshot(): Theme {
  return resolveTheme(readStoredChoice());
}

/** Null on the server: nothing there knows which theme this person uses. */
function getServerSnapshot(): Theme | null {
  return null;
}

export default function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  /*
   * Keeps the document in step with the store. A side effect, not a state
   * update — the inline script already set the attribute for the first
   * paint, and this handles the system changing underneath us.
   */
  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);

  // The same box either way, so the header does not reflow when it resolves.
  if (theme === null) {
    return <span aria-hidden className="size-7 shrink-0" />;
  }

  const next: Theme = theme === "light" ? "dark" : "light";

  function toggle() {
    storeChoice(next);
    applyTheme(next);
    // Tell every subscriber in this tab; `storage` only fires in the others.
    for (const listener of listeners) listener();
  }

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={toggle}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      {theme === "light" ? (
        // Showing the moon, because clicking it is what gets you the moon.
        <svg aria-hidden viewBox="0 0 24 24" fill="none" className="text-icon size-4">
          <path
            d="M20 14.2A8.2 8.2 0 1 1 9.8 4a6.6 6.6 0 0 0 10.2 10.2Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <svg aria-hidden viewBox="0 0 24 24" fill="none" className="text-icon size-4">
          <circle cx="12" cy="12" r="4.2" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M12 2.6v2.2M12 19.2v2.2M21.4 12h-2.2M4.8 12H2.6M18.6 5.4l-1.6 1.6M7 17l-1.6 1.6M18.6 18.6 17 17M7 7 5.4 5.4"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      )}
    </Button>
  );
}
