import { addTask, expect, nav, openApp, test } from "./fixtures";

test.describe("happy paths", () => {
  test("every view opens without errors", async ({ page }) => {
    await openApp(page);
    for (const [name, check] of [
      [/My Work/, "Waiting list"],
      [/Inbox/, null],
      [/Projects/, null],
      [/Reports/, null],
      [/Calendar/, null],
      [/Tasks/, null],
      [/Notes/, null],
    ] as const) {
      await nav(page, name);
      await expect(
        page.getByRole("navigation", { name: "Main" }).getByRole("button", { name }),
      ).toHaveAttribute("aria-current", "page");
      if (check) await expect(page.getByRole("region", { name: check })).toBeVisible();
    }
  });

  test("creates a task with shorthand and finds it after a reload", async ({ page }) => {
    await openApp(page);
    await addTask(page, "Book venue Friday 2pm !high 45m");
    await expect(page.getByText("Book venue").first()).toBeVisible();
    await page.reload();
    await expect(page.getByText("Book venue").first()).toBeVisible();
  });

  test("completes a task, hides it, and it stays completed after a reload", async ({ page }) => {
    await openApp(page);
    await addTask(page, "Water the plants");
    const box = page.getByRole("checkbox", { name: 'Mark "Water the plants" done' });
    await box.click();
    await expect(box).toHaveCount(0); // completed tasks are hidden by default
    await page.reload();
    await expect(page.getByRole("table")).toBeVisible();
    await expect(box).toHaveCount(0);
    await page.getByText("Show completed").click();
    await expect(box).toBeChecked();
  });

  test("clears urgent mail and keeps it cleared", async ({ page }) => {
    await openApp(page);
    await nav(page, /My Work/);
    const rail = page.getByRole("complementary", { name: "Urgent clearance" });
    await expect(rail.getByText(/Contract sign-off needed today/)).toBeVisible();
    await rail.getByRole("button", { name: "Clear" }).first().click();
    await expect(rail.getByText(/Contract sign-off needed today/)).toBeHidden();
    await page.reload();
    await nav(page, /My Work/);
    await expect(rail.getByText(/Contract sign-off needed today/)).toBeHidden();
  });

  test("defers urgent mail to tomorrow", async ({ page }) => {
    await openApp(page);
    await nav(page, /My Work/);
    const rail = page.getByRole("complementary", { name: "Urgent clearance" });
    await rail.getByLabel("Defer until").first().selectOption("tomorrow");
    await expect(rail.getByText(/Contract sign-off needed today/)).toBeHidden();
  });

  test("reorders the waiting list and the order sticks", async ({ page }) => {
    await openApp(page);
    await nav(page, /My Work/);
    const list = page.getByRole("region", { name: "Waiting list" });
    await addTask(page, "Alpha !low");
    await addTask(page, "Beta !low");
    const rows = () => list.getByRole("button", { name: /^(Alpha|Beta)$/ }).allTextContents();
    const before = await rows();
    await list
      .getByRole("button", { name: /Move "(Alpha|Beta)" down/ })
      .first()
      .click();
    await expect.poll(rows).not.toEqual(before);
    const after = await rows();
    await page.reload();
    await nav(page, /My Work/);
    await expect.poll(rows).toEqual(after);
  });

  test("dragging a waiting task onto the day schedules it, and dragging it back unschedules it", async ({
    page,
  }) => {
    await openApp(page);
    await nav(page, /My Work/);
    const list = page.getByRole("region", { name: "Waiting list" });
    const day = page.getByRole("group", { name: "Day schedule" });
    const card = list.getByRole("group", { name: "Approve prod deploy" });
    await expect(card).toBeVisible();
    await card.dragTo(day, { targetPosition: { x: 120, y: 300 } });
    await expect(day.getByRole("group", { name: /^Approve prod deploy, / })).toBeVisible();
    await expect(list.getByRole("group", { name: "Approve prod deploy" })).toHaveCount(0);
    await page.reload();
    await nav(page, /My Work/);
    await expect(day.getByRole("group", { name: /^Approve prod deploy, / })).toBeVisible();
    await day.getByRole("group", { name: /^Approve prod deploy, / }).dragTo(list);
    await expect(list.getByRole("group", { name: "Approve prod deploy" })).toBeVisible();
  });

  test("inbox asks which mail is waiting on you and remembers the answers", async ({ page }) => {
    await openApp(page);
    await nav(page, /Inbox/);
    const row = (subject: string) => page.getByRole("listitem").filter({ hasText: subject });
    await expect(page.getByText(/2 messages need your call/)).toBeVisible();
    await row("Contract sign-off needed today")
      .getByRole("button", { name: /^Need my action/ })
      .click();
    await row("prod deploy")
      .getByRole("button", { name: /^For awareness/ })
      .click();
    await expect(page.getByText(/Everything has your answer/)).toBeVisible();
    await page.reload();
    await nav(page, /Inbox/);
    await expect(page.getByText(/Everything has your answer/)).toBeVisible();
    await page.getByRole("tab", { name: /Need my action/ }).click();
    await expect(page.getByText("Contract sign-off needed today")).toBeVisible();
    await page.getByRole("tab", { name: /For awareness/ }).click();
    await row("prod deploy")
      .getByRole("button", { name: /^Ask me again/ })
      .click();
    await page.getByRole("tab", { name: /Needs your call/ }).click();
    await expect(row("prod deploy")).toBeVisible();
  });

  test("command palette finds and opens a view", async ({ page }) => {
    await openApp(page);
    await page.keyboard.press("Control+k");
    await page.getByRole("textbox", { name: "Search" }).fill("calendar");
    await page.keyboard.press("Enter");
    await expect(page.getByText(/Week of/)).toBeVisible();
  });

  test("keyboard shortcuts switch views", async ({ page }) => {
    await openApp(page);
    await page.keyboard.press("m");
    await expect(page.getByRole("region", { name: "Waiting list" })).toBeVisible();
    await page.keyboard.press("t");
    await expect(page.getByRole("table")).toBeVisible();
  });
});
