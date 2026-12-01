/// <reference types="vitest/config" />
import { createReadStream, existsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const PORT = 1420;
const ALLOWED_ORIGINS = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);
const MAX_BODY = 64 * 1024;

/** Shape of mcp-servers/outlook-local/src/devapi.ts (loaded from its build output). */
interface DevApi {
  sync(days?: number): Promise<unknown>;
  openEmail(entryId: string): Promise<unknown>;
  getSettings(): unknown;
  saveSettings(patch: unknown): unknown;
  teamsStatus(): Promise<unknown>;
  teamsSignIn(): Promise<unknown>;
  teamsSignOut(): Promise<unknown>;
  mcpInfo(): unknown;
  mcpTest(): Promise<unknown>;
}

/**
 * Dev only (never part of a build):
 * - GET  /local-plan.json        the latest local scan (app/.local/plan.json)
 * - /__dayfold/*                 sync, open-in-Outlook, settings, Teams sign-in, MCP info
 * Requests must come from the app itself: a custom header (forces a CORS preflight
 * that this server never approves) and, when present, a same-origin Origin header.
 */
function dayfoldDev(): Plugin {
  const planFile = fileURLToPath(new URL(".local/plan.json", import.meta.url));
  const devApiFile = fileURLToPath(
    new URL("mcp-servers/outlook-local/build/devapi.js", import.meta.url),
  );
  let api: Promise<DevApi> | undefined;
  const load = () =>
    (api ??= import(pathToFileURL(devApiFile).href).then((m) => m.devApi as DevApi));

  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(body));
  };

  const readJson = (req: IncomingMessage) =>
    new Promise<unknown>((resolve, reject) => {
      let size = 0;
      let data = "";
      req.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BODY) reject(new Error("Request too large"));
        else data += c;
      });
      req.on("end", () => {
        try {
          resolve(data ? JSON.parse(data) : {});
        } catch {
          reject(new Error("Invalid JSON"));
        }
      });
      req.on("error", reject);
    });

  return {
    name: "dayfold-dev",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/local-plan.json", (_req, res) => {
        if (!existsSync(planFile)) return send(res, 404, { error: "No scan yet" });
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        createReadStream(planFile).pipe(res);
      });

      server.middlewares.use("/__dayfold", async (req, res) => {
        const origin = req.headers.origin;
        if (req.headers["x-dayfold"] !== "1" || (origin && !ALLOWED_ORIGINS.has(origin))) {
          return send(res, 403, { error: "Forbidden" });
        }
        if (!existsSync(devApiFile)) {
          return send(res, 503, { error: "Local helper is not built. Run: npm run mcp:build" });
        }
        const route = `${req.method} ${(req.url ?? "/").split("?")[0]}`;
        try {
          const dev = await load();
          const body =
            req.method === "POST" ? ((await readJson(req)) as Record<string, unknown>) : {};
          switch (route) {
            case "POST /sync":
              return send(
                res,
                200,
                await dev.sync(typeof body.days === "number" ? body.days : undefined),
              );
            case "POST /open-email":
              return send(res, 200, await dev.openEmail(String(body.entryId ?? "")));
            case "GET /settings":
              return send(res, 200, dev.getSettings());
            case "POST /settings":
              return send(res, 200, dev.saveSettings(body));
            case "GET /teams/status":
              return send(res, 200, await dev.teamsStatus());
            case "POST /teams/sign-in":
              return send(res, 200, await dev.teamsSignIn());
            case "POST /teams/sign-out":
              return send(res, 200, await dev.teamsSignOut());
            case "GET /mcp":
              return send(res, 200, dev.mcpInfo());
            case "POST /mcp/test":
              return send(res, 200, await dev.mcpTest());
            default:
              return send(res, 404, { error: "Unknown endpoint" });
          }
        } catch (e) {
          return send(res, 400, { error: e instanceof Error ? e.message : String(e) });
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), dayfoldDev()],
  clearScreen: false,
  server: { port: PORT, strictPort: true, host: "localhost" },
  build: { target: "es2022", sourcemap: true },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    // Many UI tests run side by side; a slow machine should not turn a pass into a timeout.
    testTimeout: 20_000,
  },
});
