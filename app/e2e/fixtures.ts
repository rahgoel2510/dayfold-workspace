import { expect, test as base, type Page } from "@playwright/test";

/** Fails any test that logs a console error or throws an uncaught page error. */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(`console: ${m.text()}`);
      });
      await use(errors);
      expect(errors, "no console or page errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export const nav = (page: Page, name: RegExp | string) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("button", { name }).click();

export async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("table")).toBeVisible();
}

/** Opens the New task dialog with the keyboard and saves a task. */
export async function addTask(page: Page, title: string) {
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Task title").fill(title);
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
}
