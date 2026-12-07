// Renders banner.html to the README banner (1280x640 at 2x).
import path from "node:path";
import { browser } from "./lib.mjs";
const b = await browser();
const page = await b.newPage({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 2 });
await page.goto("file://" + path.resolve(import.meta.dirname, "banner.html"));
await page.waitForTimeout(800);
await page.screenshot({ path: process.argv[2] ?? "out/banner.png" });
await b.close();
