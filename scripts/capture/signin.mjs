// Step 1: sign the demo owner in through Clerk's own form (Clerk test address: code 424242, no email is sent),
// recording the screen, and save the session for the other scripts. The user is created once in the development
// Clerk instance (username jordan_ellis); the local database's owner has the same email, so they are linked.
import { AUTH, BASE, OUT, browser, context, demoAccount, pause, typeSlow } from "./lib.mjs";

const acct = demoAccount();
const b = await browser();
const ctx = await context(b, { video: `${OUT}/raw-onboarding`, auth: false });
const page = await ctx.newPage();
await page.goto(`${BASE}/sign-in`, { waitUntil: "load" });
const id = page.locator('input[name="identifier"]');
await id.waitFor({ timeout: 30000 });
await pause(page, 1200);
await typeSlow(id, acct.email);
await pause(page, 400);
await page.getByRole("button", { name: "Continue", exact: true }).click();
await page.waitForTimeout(3500);
console.log("after continue:", page.url());
const otp = page.locator('input[autocomplete="one-time-code"], input[inputmode="numeric"]').first();
await otp.waitFor({ timeout: 20000 });
await pause(page, 800);
await otp.click();
await page.keyboard.type("424242", { delay: 140 });
await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 30000 });
await page.waitForLoadState("load");
await pause(page, 2500);
console.log("signed in at:", page.url());
await page.screenshot({ path: `${OUT}/after-signin.png` });
console.log((await page.innerText("body")).slice(0, 700));
await ctx.storageState({ path: AUTH });
await ctx.close();
await b.close();
