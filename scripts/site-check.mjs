// Checks the public site in a real browser: every local file loads, no console errors, no serious
// accessibility violations, no sideways scrolling on a phone, and the ad and consent flow behaves.
//   node scripts/site-check.mjs [baseUrl]      (default http://localhost:4190/, see site/ README in the plan)
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "app", "package.json"));
const { chromium } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;

const base = process.argv[2] ?? "http://localhost:4190/";
let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures += 1;
};

const browser = await chromium.launch();
for (const [name, viewport] of [
  ["desktop", { width: 1440, height: 900 }],
  ["phone", { width: 390, height: 800 }],
]) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const problems = [];
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(String(e)));
  const missing = [];
  page.on("response", (r) => r.status() >= 400 && missing.push(`${r.status()} ${r.url()}`));

  for (const url of ["", "privacy.html"]) {
    missing.length = 0;
    problems.length = 0;
    await page.goto(new URL(url, base).href);
    await page.waitForLoadState("networkidle");
    check(missing.length === 0, `${name} ${url || "/"}: every file loads ${missing.join(", ")}`);
    check(problems.length === 0, `${name} ${url || "/"}: no console errors ${problems.join(" | ")}`);
    const broken = await page.$$eval("img", (imgs) => imgs.filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src));
    check(broken.length === 0, `${name} ${url || "/"}: images decode ${broken.join(", ")}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!overflow, `${name} ${url || "/"}: no sideways scroll`);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    const bad = axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    check(bad.length === 0, `${name} ${url || "/"}: accessibility ${bad.map((v) => `${v.id}(${v.nodes.length})`).join(", ")}`);
  }

  if (name === "desktop") {
    await page.goto(base);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    check(await page.locator("#consent").isVisible(), "consent banner shows before a choice");
    check((await page.locator(".ad:visible").count()) === 3, "three labelled ad placeholders are reserved");
    const adScripts = await page.$$eval('script[src*="googlesyndication"]', (s) => s.length);
    check(adScripts === 0, "no ad code is loaded without a configured id");
    await page.click("#consent-decline");
    check((await page.locator(".ad:visible").count()) === 0, "declining hides the ad slots");
    check(!(await page.locator("#consent").isVisible()), "the banner goes away after a choice");
    await page.click("#cookie-settings");
    check(await page.locator("#consent").isVisible(), "ad and cookie choices reopen the banner");
    await page.evaluate(() => localStorage.setItem("dayfold.adfree", "1"));
    await page.reload();
    check((await page.locator(".ad:visible").count()) === 0 && !(await page.locator("#consent").isVisible()), "an ad-free supporter sees no ads and no banner");
  }
  await page.close();
}

// SEO basics on the home page.
const page = await browser.newPage();
await page.goto(base);
const seo = await page.evaluate(() => ({
  title: document.title,
  description: document.querySelector('meta[name="description"]')?.content ?? "",
  canonical: document.querySelector('link[rel="canonical"]')?.href ?? "",
  ogImage: document.querySelector('meta[property="og:image"]')?.content ?? "",
  h1: document.querySelectorAll("h1").length,
  lang: document.documentElement.lang,
  ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent)),
  imgsWithoutAlt: [...document.images].filter((i) => !i.hasAttribute("alt")).length,
}));
check(seo.title.length > 20 && seo.title.length <= 65, `title length ${seo.title.length}`);
check(seo.description.length >= 100 && seo.description.length <= 170, `description length ${seo.description.length}`);
check(seo.canonical.startsWith("https://"), "canonical is absolute https");
check(seo.ogImage.startsWith("https://"), "og:image is absolute https");
check(seo.h1 === 1, "exactly one h1");
check(seo.lang === "en", "html lang is set");
check(seo.imgsWithoutAlt === 0, "every image has an alt attribute");
check(Array.isArray(seo.ld) && seo.ld[0]["@graph"]?.length === 2, "structured data parses (software and FAQ)");
await browser.close();

console.log(failures ? `\n${failures} check(s) failed` : "\nAll site checks passed");
process.exit(failures ? 1 : 0);
