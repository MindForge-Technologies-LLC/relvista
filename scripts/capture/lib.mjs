// Shared bits for the README capture scripts. Everything runs against a LOCAL server (http://localhost:3999) and the
// development Clerk instance from .env.local, with a Clerk test address (+clerk_test, code 424242): no real email.
import { chromium } from "playwright";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

export const BASE = process.env.CAPTURE_BASE ?? "http://localhost:3999";
export const OUT = path.resolve(import.meta.dirname, "out");
export const AUTH = path.resolve(import.meta.dirname, ".auth/state.json");
mkdirSync(OUT, { recursive: true });
mkdirSync(path.dirname(AUTH), { recursive: true });

/** The demo owner. The password is generated once and kept in a git-ignored file, never committed. */
export function demoAccount() {
  const file = path.resolve(import.meta.dirname, ".demo-account.json");
  if (!existsSync(file)) {
    writeFileSync(file, JSON.stringify({
      username: "jordan_ellis",
      email: "jordan.ellis+clerk_test@example.com",
      password: `Rv-${randomBytes(12).toString("base64url")}!9`,
    }, null, 2));
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

function chromePath() {
  const base = path.join(process.env.HOME, "Library/Caches/ms-playwright");
  for (const dir of ["chromium-1255", "chromium-1248"]) {
    const exe = path.join(base, dir, "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
    if (existsSync(exe)) return exe;
  }
  return undefined;
}

export async function browser() {
  return chromium.launch({ executablePath: chromePath() });
}

/** A 1440x900 context at 2x (crisp screenshots); video at 1440x900 when `video` is a folder. */
export async function context(b, { video, auth = true } = {}) {
  return b.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: "light",
    ...(auth && existsSync(AUTH) ? { storageState: AUTH } : {}),
    ...(video ? { recordVideo: { dir: video, size: { width: 1440, height: 900 } } } : {}),
  });
}

/** Human pace for videos: type like a person, pause between steps. */
export const pause = (page, ms = 900) => page.waitForTimeout(ms);
export async function typeSlow(locator, text) {
  await locator.click();
  await locator.pressSequentially(text, { delay: 45 });
}
