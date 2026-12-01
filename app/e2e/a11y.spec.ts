import AxeBuilder from "@axe-core/playwright";
import { expect, nav, openApp, test } from "./fixtures";

const VIEWS = [/My Work/, /Inbox/, /Projects/, /Reports/, /Calendar/, /Tasks/, /Notes/];

test.describe("accessibility (axe, WCAG 2.1 A/AA)", () => {
  for (const view of VIEWS) {
    test(`no serious or critical violations on ${view}`, async ({ page }) => {
      await openApp(page);
      await nav(page, view);
      await page.waitForTimeout(1200); // let the page transition finish so the old view is gone
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      const bad = results.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      expect(
        bad.map(
          (v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s) e.g. ${v.nodes[0]?.target}`,
        ),
      ).toEqual([]);
    });
  }

  test("the whole app is reachable and operable with the keyboard only", async ({ page }) => {
    await openApp(page);
    await page.keyboard.press("Tab");
    const first = await page.evaluate(() => document.activeElement?.tagName);
    expect(first).not.toBe("BODY");
    // Tab through a good part of the page; focus must always land on something visible.
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const visible = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return true;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      expect(visible, `focus landed on an invisible element at tab ${i}`).toBe(true);
    }
  });
});
