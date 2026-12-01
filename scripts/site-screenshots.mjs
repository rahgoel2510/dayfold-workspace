// Captures the product screenshots used on the public site (site/img), from the app's built-in
// sample data, so no real mail, chats or issues ever appear on the page.
//
//   npm run build -w @dayfold/app && node scripts/site-screenshots.mjs
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "app", "package.json"));
const { chromium } = require("@playwright/test");
const sharp = require("sharp");

const out = path.join(root, "site", "img");
mkdirSync(out, { recursive: true });
const PORT = 4181;

const preview = spawn(process.execPath, [path.join(root, "node_modules", "vite", "bin", "vite.js"), "preview", "--port", String(PORT), "--strictPort"], {
  cwd: path.join(root, "app"),
  stdio: "ignore",
});
const stop = () => preview.kill();
process.on("exit", stop);

async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`http://localhost:${PORT}/`)).ok) return;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("preview server did not start");
}

try {
  await waitUp();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await page.goto(`http://localhost:${PORT}/`);
  await page.getByRole("navigation", { name: "Main" }).waitFor();
  await page.waitForTimeout(1500);

  const nav = async (name) => {
    await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name }).click();
    await page.waitForTimeout(1400);
  };
  const shot = async (file) => {
    const png = await page.screenshot();
    await sharp(png).webp({ quality: 86 }).toFile(path.join(out, `${file}.webp`));
    console.log("wrote", file);
  };

  await nav(/My Work/);
  await shot("my-work");
  await nav(/Inbox/);
  await shot("inbox");
  await nav(/Projects/);
  await shot("projects");
  await page.getByTitle("Profile and settings").click();
  await page.getByRole("menuitem", { name: /settings/i }).click();
  await page.waitForTimeout(1600);
  await shot("settings");
  await browser.close();
} finally {
  stop();
}
