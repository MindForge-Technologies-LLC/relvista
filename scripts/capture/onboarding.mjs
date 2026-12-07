// Step 2: record the first-run welcome flow, from "Welcome" to the workspace, at human pace.
// Needs onboarding unset on the demo user (publicMetadata.onboarding = null in the development Clerk instance).
import { BASE, OUT, browser, context, pause, typeSlow } from "./lib.mjs";

const b = await browser();
const ctx = await context(b, { video: `${OUT}/raw-onboarding` });
const page = await ctx.newPage();
const shot = (n) => page.screenshot({ path: `${OUT}/onboarding-${n}.png` });
await page.goto(`${BASE}/companies`, { waitUntil: "load" });
await page.waitForURL(/\/welcome/, { timeout: 30000 });
await page.getByRole("button", { name: /Let's go/ }).waitFor();
await pause(page, 1800); await shot("0-welcome");
await page.getByRole("button", { name: /Let's go/ }).click(); await pause(page, 1200);

// 1 · Workspace
const name = page.locator("main input").first();
await name.click(); await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("Backspace");
await typeSlow(name, "Northwind Studio"); await pause(page, 700); await shot("1-workspace");
await page.getByRole("button", { name: /^Continue/ }).click(); await pause(page, 1800);

// 2 · Focus
await page.getByText("Forecast with confidence").click(); await pause(page, 700);
await page.getByRole("button", { name: "Founder", exact: true }).click(); await pause(page, 900); await shot("2-focus");
await page.getByRole("button", { name: /^Continue/ }).click(); await pause(page, 1800);

// 3 · Data
await page.getByText("Start from a clean slate").click(); await pause(page, 1000); await shot("3-data");
await page.getByRole("button", { name: /^Continue/ }).click(); await pause(page, 2200);

// 4 · Team
await shot("4-team"); await pause(page, 900);
await page.getByRole("button", { name: /^Continue/ }).click(); await pause(page, 2200);

// Done
await shot("5-done"); await pause(page, 1500);
const finish = page.getByRole("button").filter({ hasText: /pipeline|workspace|Open|Go to|Start/i }).last();
console.log("finish button:", await finish.innerText().catch(() => "?"));
await finish.click();
await page.waitForURL((u) => !u.pathname.startsWith("/welcome"), { timeout: 30000 });
await page.waitForLoadState("load"); await pause(page, 3000); await shot("6-app");
console.log("landed on", page.url());
await ctx.close(); await b.close();
