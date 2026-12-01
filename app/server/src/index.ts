/**
 * Starts Dayfold on this PC: the built web app plus the Outlook/Teams API, on localhost only.
 *
 *   npm start            build everything, then run this
 *   npm run serve        run this (after a build)
 *
 * Always port 3210, so the address never changes. If something already holds it, an old
 * Dayfold is stopped and replaced; another program is only stopped with --force
 * (`npm start -- --force`). DAYFOLD_PORT exists for tests; the server only listens on loopback.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createApp, type LocalApi } from "./app.js";
import { claimPort } from "./port.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const staticDir = path.resolve(here, "../../dist");
const helper = path.resolve(here, "../../mcp-servers/outlook-local/build/devapi.js");

const fail = (text: string): never => {
  console.error(`Dayfold: ${text}`);
  process.exit(1);
};

const port = Number(process.env.DAYFOLD_PORT ?? 3210);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  fail("DAYFOLD_PORT must be 1024 to 65535.");
if (!existsSync(path.join(staticDir, "index.html")))
  fail("the web app is not built. Run: npm run build");
if (!existsSync(helper)) fail("the Outlook helper is not built. Run: npm run mcp:build");

const { devApi } = (await import(pathToFileURL(helper).href)) as { devApi: LocalApi };
const app = createApp({ api: devApi, staticDir, port, logger: false });

const force = process.argv.includes("--force") || process.env.DAYFOLD_FORCE_PORT === "1";

async function listen(): Promise<void> {
  // "localhost" resolves to both loopback addresses (127.0.0.1 and ::1), so the page opens
  // whichever one the browser tries first. Neither is reachable from other computers.
  await app.listen({ host: "localhost", port });
}

try {
  try {
    await listen();
  } catch (e) {
    if ((e as { code?: string }).code !== "EADDRINUSE") throw e;
    const claim = await claimPort(port, { force });
    if (!claim.ok) fail(claim.reason);
    if (claim.ok && claim.killed) {
      console.log(
        `Stopped the old ${claim.killed.name} (process ${claim.killed.pid}) that was using port ${port}.`,
      );
    }
    await listen();
  }
} catch (e) {
  fail(String(e));
}
console.log(`Dayfold is running at http://localhost:${port}  (this PC only; Ctrl+C to stop)`);

const stop = () => void app.close().then(() => process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
