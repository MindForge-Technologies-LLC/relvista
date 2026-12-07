// Step 3: README screenshots of each main screen (2x, light and dark) and a recorded tour.
import { BASE, OUT, browser, context, pause } from "./lib.mjs";

const SCREENS = [
  ["companies", "/companies"], ["deals", "/deals"], ["forecast", "/forecast"], ["review", "/review"],
];
const b = await browser();

// Screenshots
for (const scheme of ["light", "dark"]) {
  const ctx = await context(b);
  const page = await ctx.newPage();
  await page.emulateMedia({ colorScheme: scheme });
  for (const [name, path] of SCREENS) {
    await page.goto(`${BASE}${path}`, { waitUntil: "load" });
    await pause(page, 2200);
    if (scheme === "dark") await page.evaluate(() => { document.documentElement.classList.add("dark"); document.documentElement.dataset.theme = "dark"; });
    await page.screenshot({ path: `${OUT}/screen-${name}-${scheme}.png` });
    console.log(scheme, name, page.url().replace(BASE, ""));
  }
  // A company record
  if (scheme === "light") {
    await page.goto(`${BASE}/companies`, { waitUntil: "load" }); await pause(page, 1500);
    await page.locator("text=Juniper Works >> visible=true").first().click(); await pause(page, 2500);
    await page.screenshot({ path: `${OUT}/screen-company-light.png` });
    console.log("company", page.url().replace(BASE, ""));
  }
  await ctx.close();
}

// Recorded tour
const ctx = await context(b, { video: `${OUT}/raw-tour` });
const page = await ctx.newPage();
await page.goto(`${BASE}/companies`, { waitUntil: "load" }); await pause(page, 2000);
await page.mouse.move(900, 400); await page.mouse.wheel(0, 500); await pause(page, 1200); await page.mouse.wheel(0, -500); await pause(page, 800);
await page.locator("text=Juniper Works >> visible=true").first().click(); await pause(page, 3000);
for (const path of ["/deals", "/forecast", "/review"]) {
  await page.goto(`${BASE}${path}`, { waitUntil: "load" }); await pause(page, 2600);
  await page.mouse.move(900, 500); await page.mouse.wheel(0, 350); await pause(page, 1200); await page.mouse.wheel(0, -350); await pause(page, 600);
}
await ctx.close(); await b.close();
