/**
 * Light and dark.
 *
 * Dark is the palette the product was designed in and stays the value of
 * `:root`; `:root[data-theme="light"]` in `globals.css` overrides every
 * colour token.
 *
 * ## Why the document always carries an explicit `data-theme`
 *
 * The obvious way to honour the operating system is a
 * `prefers-color-scheme` media query, which means writing the light palette
 * twice — once for the query and once for the explicit choice — and letting
 * the two drift. Resolving the preference here instead means CSS only ever
 * answers "is it light", and the stylesheet holds one copy.
 *
 * ## Why it is an inline script
 *
 * A theme applied after hydration is a flash of the wrong one on every cold
 * load, which is worse on a dark-first app than on a light-first one. This
 * runs in `<head>`, before the body is painted. It is the same shape as
 * `SIDEBAR_WIDTH_SCRIPT` beside it and for the same reason.
 */

export const THEME_STORAGE_KEY = "theme";
export const THEME_ATTRIBUTE = "data-theme";

/** What the person chose. "system" means follow the operating system. */
export type ThemeChoice = "light" | "dark" | "system";

/** What is actually on screen once "system" has been resolved. */
export type Theme = "light" | "dark";

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === "light" || value === "dark" || value === "system";
}

/**
 * Resolves a choice against the operating system.
 *
 * Dark is the fallback when `matchMedia` is unavailable, because dark is
 * this application's default rather than a preference.
 */
export function resolveTheme(choice: ThemeChoice): Theme {
  if (choice !== "system") return choice;
  if (typeof window === "undefined" || !window.matchMedia) return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

export function applyTheme(theme: Theme) {
  document.documentElement.setAttribute(THEME_ATTRIBUTE, theme);
}

export function readStoredChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeChoice(stored) ? stored : "system";
  } catch {
    // Private windows and blocked site data throw on access rather than
    // returning null, and a theme is not worth failing a page load over.
    return "system";
  }
}

export function storeChoice(choice: ThemeChoice) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    // The choice still applies for this page; it just will not be
    // remembered. Better than throwing inside a click handler.
  }
}

/*
 * Minified by hand because it ships in the document on every request, and
 * because a build step for eight lines is a build step to maintain. It must
 * not throw: a storage access that fails in a private window would
 * otherwise take the whole page down before anything rendered.
 */
export const THEME_SCRIPT = `try{var c=localStorage.getItem("${THEME_STORAGE_KEY}");var t=(c==="light"||c==="dark")?c:(window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark");document.documentElement.setAttribute("${THEME_ATTRIBUTE}",t)}catch(e){document.documentElement.setAttribute("${THEME_ATTRIBUTE}","dark")}`;
