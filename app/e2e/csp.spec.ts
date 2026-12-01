import { readFileSync } from "node:fs";
import path from "node:path";
import { addTask, expect, nav, openApp, test } from "./fixtures";

/** The exact policy nginx sends in production (nginx.conf at the repo root). */
function productionCsp(): string {
  const conf = readFileSync(path.resolve(process.cwd(), "../nginx.conf"), "utf8");
  const m = conf.match(/add_header Content-Security-Policy "([^"]+)"/);
  if (!m) throw new Error("no Content-Security-Policy in nginx.conf");
  return m[1]!;
}

test.describe("production CSP", () => {
  test("the app works with the real policy and nothing is blocked", async ({ page }) => {
    const csp = productionCsp();
    const violations: string[] = [];
    page.on("console", (m) => {
      if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text());
    });
    await page.route("**/*", async (route) => {
      const res = await route.fetch();
      await route.fulfill({
        response: res,
        headers: { ...res.headers(), "content-security-policy": csp },
      });
    });
    await openApp(page);
    await addTask(page, "Under CSP !high 30m");
    await expect(page.getByText("Under CSP").first()).toBeVisible();
    for (const view of [/My Work/, /Calendar/, /Reports/, /Notes/]) await nav(page, view);
    expect(violations, "CSP violations").toEqual([]);
  });

  test("the policy forbids inline scripts, eval and framing", () => {
    const csp = productionCsp();
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });
});
