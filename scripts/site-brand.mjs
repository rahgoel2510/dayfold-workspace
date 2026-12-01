// Makes the logo, favicon and social-share card for the public site (site/img).
//   node scripts/site-brand.mjs
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "package.json"));
const sharp = require("sharp");
const out = path.join(root, "site", "img");
mkdirSync(out, { recursive: true });

const logo = path.join(root, "app", "src", "assets", "brand", "logo-full-768.webp");

await sharp(logo).resize(512, 512).png().toFile(path.join(out, "logo-512.png"));
await sharp(logo).resize(192, 192).png().toFile(path.join(out, "logo-192.png"));
await sharp(logo).resize(180, 180).png().toFile(path.join(out, "apple-touch-icon.png"));
await sharp(logo).resize(64, 64).png().toFile(path.join(out, "favicon-64.png"));
await sharp(logo).resize(40, 40).webp({ quality: 90 }).toFile(path.join(out, "logo-40.webp"));

// 1200x630 card for link previews: navy, the logo, the name and the promise.
const mark = await sharp(logo).resize(200, 200).png().toBuffer();
const svg = Buffer.from(`
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#10214B"/><stop offset="1" stop-color="#1B3A7A"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#g)"/>
  <rect x="0" y="600" width="1200" height="30" fill="#FFFFFF"/>
  <text x="330" y="270" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="96" font-weight="700" fill="#FFFFFF">Dayfold</text>
  <text x="330" y="340" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="38" fill="#C9D8FF">Your whole work day, folded into one calm view.</text>
  <text x="330" y="420" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="28" fill="#9DB4E8">Outlook · Microsoft Teams · Jira · MCP</text>
  <text x="330" y="470" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="28" fill="#9DB4E8">Private by design. Runs on your PC.</text>
</svg>`);
await sharp(svg)
  .composite([{ input: mark, left: 90, top: 150 }])
  .png({ compressionLevel: 9 })
  .toFile(path.join(out, "og-card.png"));
console.log("brand images written");
