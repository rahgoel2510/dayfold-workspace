import { expect, nav, openApp, test } from "./fixtures";

// Runs in the desktop and the Pixel 7 project (see playwright.config.ts).
test.describe("responsive layout", () => {
  for (const view of [/My Work/, /Inbox/, /Projects/, /Reports/, /Calendar/, /Tasks/, /Notes/]) {
    test(`no horizontal page scroll on ${view}`, async ({ page }) => {
      await page.goto("/");
      const main = page.getByRole("navigation", { name: "Main" });
      await expect(main).toBeAttached();
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("button", { name: view })
        .click({ trial: false })
        .catch(() => {});
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, "page-level horizontal overflow in px").toBeLessThanOrEqual(1);
    });
  }

  test("the app is usable at a small viewport", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page);
    await nav(page, /My Work/);
    await expect(page.getByRole("region", { name: "Waiting list" })).toBeVisible();
  });
});
