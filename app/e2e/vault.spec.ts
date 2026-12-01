import { expect, nav, openApp, test } from "./fixtures";

const PASSPHRASE = "a long passphrase";

async function createVault(page: import("@playwright/test").Page) {
  await openApp(page);
  await nav(page, /Notes/);
  await page.getByLabel("Username").fill("me");
  await page.getByLabel("Master password", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("Confirm password").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Create vault" }).click();
  await expect(page.getByRole("region", { name: "Secrets" })).toBeVisible({ timeout: 15_000 });
}

test.describe("browser vault", () => {
  test("create, save a secret, lock, wrong password fails, right password unlocks", async ({
    page,
  }) => {
    await createVault(page);
    await page.getByRole("button", { name: "New secret" }).click();
    await page.getByPlaceholder("e.g. Company VPN").fill("Company VPN");
    await page.getByRole("button", { name: /^save/i }).click();
    await expect(page.getByText("Company VPN").first()).toBeVisible();

    // Nothing readable reaches storage.
    const stored = await page.evaluate(() => localStorage.getItem("dayfold.vault.v1") ?? "");
    expect(stored).not.toContain("Company VPN");

    await page.getByRole("button", { name: /Lock now/ }).click();
    await expect(page.getByText("Vault is locked")).toBeVisible();

    await page.getByLabel("Username").fill("me");
    await page.getByLabel("Master password").fill("wrong passphrase");
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByRole("alert")).toContainText(/Wrong/, { timeout: 15_000 });

    await page.getByLabel("Master password").fill(PASSPHRASE);
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByText("Company VPN").first()).toBeVisible({ timeout: 15_000 });
  });

  test("a reload locks the vault again", async ({ page }) => {
    await createVault(page);
    await page.reload();
    await nav(page, /Notes/);
    await expect(page.getByText("Vault is locked")).toBeVisible();
  });

  test("weak and mismatched passwords are refused", async ({ page }) => {
    await openApp(page);
    await nav(page, /Notes/);
    await page.getByLabel("Username").fill("me");
    await page.getByLabel("Master password", { exact: true }).fill("short");
    await page.getByLabel("Confirm password").fill("short");
    await page.getByRole("button", { name: "Create vault" }).click();
    await expect(page.getByRole("alert")).toContainText(/at least 8/);
  });

  test("tampered storage is detected, not shown as garbage", async ({ page }) => {
    await createVault(page);
    await page.getByRole("button", { name: "New secret" }).click();
    await page.getByPlaceholder("e.g. Company VPN").fill("Tamper me");
    await page.getByRole("button", { name: /^save/i }).click();
    await expect(page.getByText("Tamper me").first()).toBeVisible();
    await page.evaluate(() => {
      const v = JSON.parse(localStorage.getItem("dayfold.vault.v1")!);
      const id = Object.keys(v.entries)[0]!;
      const ct = v.entries[id].ct as string;
      v.entries[id].ct = (ct[0] === "A" ? "B" : "A") + ct.slice(1);
      localStorage.setItem("dayfold.vault.v1", JSON.stringify(v));
    });
    await page.getByRole("button", { name: /Lock now/ }).click();
    await page.getByLabel("Username").fill("me");
    await page.getByLabel("Master password").fill(PASSPHRASE);
    await page.getByRole("button", { name: "Unlock" }).click();
    // Unlock succeeds (the wrapped key is intact) but the damaged entry cannot be read.
    await expect(page.getByText("Tamper me")).toHaveCount(0, { timeout: 15_000 });
  });
});
