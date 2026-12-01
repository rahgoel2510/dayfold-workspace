// Builds every brand asset from the designer's master logo.
//
//   npm run brand            (from the repo root)
//
// Source: specs/assets/DailyFolfLogo.png (2048x2048).
// - "mark": the DF monogram only. The folded corner accents are painted out and the
//   monogram is re-centred, so it stays legible at 16-32 px (favicon, taskbar, sidebar).
// - "full": the complete artwork, for large placements (lock screen, splash).
// Outputs are small WebP/PNG files, so the 3 MB master never ships in the app.
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "..");
const SRC = path.resolve(app, "../specs/assets/DailyFolfLogo.png");
const BRAND = path.join(app, "src/assets/brand");
const PUBLIC = path.join(app, "public");
const ICON_SRC = path.join(app, "src-tauri/app-icon.png");

const roundedMask = (size, radiusRatio) =>
  Buffer.from(
    `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${Math.round(size * radiusRatio)}" ry="${Math.round(size * radiusRatio)}"/></svg>`,
  );

async function rounded(input, size, radiusRatio) {
  return sharp(await sharp(input).resize(size, size).png().toBuffer())
    .composite([{ input: roundedMask(size, radiusRatio), blend: "dest-in" }])
    .png();
}

const meta = await sharp(SRC).metadata();
if (meta.width !== 2048 || meta.height !== 2048) {
  throw new Error(`Expected a 2048x2048 master, got ${meta.width}x${meta.height}`);
}

// Background colour, sampled from an empty area of the artwork.
const { data } = await sharp(SRC)
  .extract({ left: 120, top: 120, width: 1, height: 1 })
  .raw()
  .toBuffer({ resolveWithObject: true });
const navy = { r: data[0], g: data[1], b: data[2] };
const navyHex = `#${[navy.r, navy.g, navy.b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;

const patch = (left, top, width, height) => ({
  input: { create: { width, height, channels: 3, background: navy } },
  left,
  top,
});

// 1. Monogram: cover the two corner folds, then crop a square around the DF.
const cleaned = await sharp(SRC)
  .removeAlpha()
  .composite([patch(1470, 0, 578, 470), patch(1455, 1445, 593, 603)])
  .png()
  .toBuffer();
const SIDE = 1720;
const mark = await sharp(cleaned)
  .extract({ left: 992 - SIDE / 2, top: 967 - SIDE / 2, width: SIDE, height: SIDE })
  .resize(1024, 1024)
  .png()
  .toBuffer();

await mkdir(BRAND, { recursive: true });
await mkdir(PUBLIC, { recursive: true });

// 2. App icon source for `tauri icon` (Windows 11 / macOS style rounded square).
await (await rounded(mark, 1024, 0.22)).toFile(ICON_SRC);

// 3. Web assets.
for (const size of [64, 128, 256]) {
  await (
    await rounded(mark, size, 0.24)
  )
    .webp({ quality: 92 })
    .toFile(path.join(BRAND, `logo-mark-${size}.webp`));
}
await (
  await rounded(SRC, 768, 0.12)
)
  .webp({ quality: 90 })
  .toFile(path.join(BRAND, "logo-full-768.webp"));
await (await rounded(mark, 64, 0.24)).toFile(path.join(PUBLIC, "favicon.png"));

console.log(`Brand assets written. Background colour ${navyHex}.`);
