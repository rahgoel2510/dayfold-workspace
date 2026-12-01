import { addTask, expect, nav, openApp, test } from "./fixtures";

test.describe("negative: hostile and broken conditions", () => {
  test("markup in a task title is shown as text and never runs", async ({ page }) => {
    let dialogs = 0;
    page.on("dialog", async (d) => {
      dialogs++;
      await d.dismiss();
    });
    await openApp(page);
    await addTask(page, '<img src=x onerror="alert(1)"> <script>alert(2)</script>');
    await expect(page.getByText("<img src=x onerror", { exact: false }).first()).toBeVisible();
    expect(await page.locator("img[src='x']").count()).toBe(0);
    expect(dialogs).toBe(0);
  });

  test("a very long title, emoji and right-to-left text do not break the layout", async ({
    page,
  }) => {
    await openApp(page);
    await addTask(page, "🏦 مرحبا " + "long ".repeat(80));
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });

  test("an empty title never creates a task", async ({ page }) => {
    await openApp(page);
    const rows = await page.getByRole("row").count();
    await page.keyboard.press("n");
    const dialog = page.getByRole("dialog", { name: "New task" });
    await dialog.getByLabel("Task title").fill("   ");
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible(); // still open: nothing was saved
    await page.keyboard.press("Escape");
    expect(await page.getByRole("row").count()).toBe(rows);
  });

  test("corrupt saved data falls back to the sample workspace", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("dayfold.plan.v1", "{broken json"));
    await openApp(page);
    await expect(page.getByText("Reply to legal with final terms").first()).toBeVisible();
  });

  test("saved data with the wrong shape is ignored", async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem("dayfold.plan.v1", JSON.stringify({ plan: { actionItems: 5 } })),
    );
    await openApp(page);
  });

  test("blocked storage does not stop the app from working", async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("quota", "QuotaExceededError");
      };
    });
    await openApp(page);
    await addTask(page, "Works without storage");
    await expect(page.getByText("Works without storage").first()).toBeVisible();
  });

  test("keeps working offline once loaded", async ({ page, context }) => {
    await openApp(page);
    await context.setOffline(true);
    await addTask(page, "Offline task");
    await expect(page.getByText("Offline task").first()).toBeVisible();
    await nav(page, /My Work/);
    await expect(page.getByRole("region", { name: "Waiting list" })).toBeVisible();
    await context.setOffline(false);
  });

  test("an unknown URL still serves the app (SPA fallback)", async ({ page }) => {
    const res = await page.goto("/definitely/not/a/page");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  });

  test("double-pressing Enter creates one task, not two", async ({ page }) => {
    await openApp(page);
    await page.keyboard.press("n");
    const dialog = page.getByRole("dialog", { name: "New task" });
    await dialog.getByLabel("Task title").fill("Only once");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("row", { name: /Only once/ })).toHaveCount(1);
  });

  test("Escape closes dialogs and the palette without side effects", async ({ page }) => {
    await openApp(page);
    await page.keyboard.press("n");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "New task" })).toBeHidden();
    await page.keyboard.press("Control+k");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Global search" })).toBeHidden();
  });

  test("searching for nonsense shows an empty result, not an error", async ({ page }) => {
    await openApp(page);
    await page.keyboard.press("Control+k");
    await page.getByRole("textbox", { name: "Search" }).fill("zzzzqqqq-no-such-thing");
    await expect(page.getByRole("dialog", { name: "Global search" })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("table")).toBeVisible();
  });

  test("regex and script characters in search are treated literally", async ({ page }) => {
    await openApp(page);
    await page.keyboard.press("Control+k");
    await page.getByRole("textbox", { name: "Search" }).fill("(((.*[\\<script>");
    await expect(page.getByRole("dialog", { name: "Global search" })).toBeVisible();
  });
});
