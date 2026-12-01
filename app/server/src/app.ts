import { readFileSync } from "node:fs";
import path from "node:path";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";

/** What the server needs from the Outlook/Teams helper. Results are passed through as JSON. */
export interface LocalApi {
  sync(days?: number): Promise<unknown>;
  openEmail(entryId: string): Promise<unknown>;
  getSettings(): unknown;
  saveSettings(patch: unknown): unknown;
  teamsStatus(): Promise<unknown>;
  openTeamsChat(title: string): Promise<unknown>;
  /** Jira set-up state. With check, Jira is asked to confirm the saved address and token. */
  jiraStatus(check?: boolean): Promise<unknown>;
  /** Saves the Jira API token. The token is never returned or logged. */
  jiraSaveToken(token: unknown): Promise<unknown>;
  jiraClearToken(): Promise<unknown>;
  mcpInfo(): unknown;
  mcpTest(): Promise<unknown>;
  mcpStatus(): Promise<unknown>;
}

export interface AppOptions {
  api: LocalApi;
  /** Folder with the built web app (app/dist). Omit to run the API only. */
  staticDir?: string;
  /** Port the server listens on; needed to build the allowed Host and Origin lists. */
  port: number;
  logger?: boolean;
}

export const API_PREFIX = "/__dayfold";
export const MAX_BODY_BYTES = 64 * 1024;
/** The page checks for this tag to know a local server is behind it. */
export const LOCAL_META = '<meta name="dayfold-local" content="1">';

/** Same policy as nginx.conf: the app needs no inline scripts, eval, framing or third parties. */
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * The local server. It only ever listens on 127.0.0.1 (see index.ts) and, on top of that,
 * refuses requests that look like a web page on another site talking to it:
 *  - Host must be localhost:<port> (blocks DNS rebinding).
 *  - API calls need the X-Dayfold header, which forces a CORS preflight this server never
 *    approves, and any Origin header must be this server's own.
 */
export function createApp(opts: AppOptions): FastifyInstance {
  const { api, port } = opts;
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]);
  const origins = new Set([...hosts].map((h) => `http://${h}`));

  const app = Fastify({
    logger: opts.logger ?? false,
    bodyLimit: MAX_BODY_BYTES,
  });

  app.addHook("onRequest", async (req, reply) => {
    if (!req.headers.host || !hosts.has(req.headers.host.toLowerCase())) {
      return reply.code(403).send({ error: "Forbidden" });
    }
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    reply.header("Cross-Origin-Resource-Policy", "same-origin");
  });

  const guard = async (req: FastifyRequest, reply: FastifyReply) => {
    const origin = req.headers.origin;
    if (req.headers["x-dayfold"] !== "1" || (origin && !origins.has(origin))) {
      return reply.code(403).send({ error: "Forbidden" });
    }
    reply.header("Cache-Control", "no-store");
  };

  // JSON only: drop Fastify's built-in text/plain parser so a plain-text or form post from
  // another site is refused (415) instead of reaching the helper as a string.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    try {
      done(null, body ? JSON.parse(body as string) : {});
    } catch {
      done(Object.assign(new Error("Invalid JSON"), { statusCode: 400 }), undefined);
    }
  });

  app.setErrorHandler((err, _req, reply) => {
    const e = err as Error & { statusCode?: number; code?: string };
    const status =
      e.code === "FST_ERR_CTP_BODY_TOO_LARGE"
        ? 413
        : e.statusCode && e.statusCode < 500
          ? e.statusCode
          : 400;
    const text = status === 413 ? "Request too large" : message(err);
    void reply.code(status).send({ error: text });
  });

  // Only one scan at a time: a second click joins the one already running.
  let syncing: Promise<unknown> | undefined;
  const sync = (days?: number) => {
    syncing ??= api.sync(days).finally(() => (syncing = undefined));
    return syncing;
  };

  app.register(
    async (r) => {
      r.addHook("onRequest", guard); // before the body is read, so a cross-site post never gets parsed
      r.post("/sync", async (req) => {
        const days = (req.body as { days?: unknown } | undefined)?.days;
        return sync(typeof days === "number" ? days : undefined);
      });
      r.post("/open-email", async (req) =>
        api.openEmail(String((req.body as { entryId?: unknown } | undefined)?.entryId ?? "")),
      );
      r.get("/settings", async () => api.getSettings());
      r.post("/settings", async (req) => api.saveSettings(req.body ?? {}));
      r.get("/teams/status", async () => api.teamsStatus());
      r.post("/teams/open", async (req) =>
        api.openTeamsChat(String((req.body as { title?: unknown } | undefined)?.title ?? "")),
      );
      r.get("/jira/status", async () => api.jiraStatus(false));
      r.post("/jira/test", async () => api.jiraStatus(true));
      r.post("/jira/token", async (req) =>
        api.jiraSaveToken((req.body as { token?: unknown } | undefined)?.token),
      );
      r.post("/jira/token/clear", async () => api.jiraClearToken());
      r.get("/mcp", async () => api.mcpInfo());
      r.post("/mcp/test", async () => api.mcpTest());
      r.get("/mcp/status", async () => api.mcpStatus());
      r.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: "Unknown endpoint" }));
    },
    { prefix: API_PREFIX },
  );

  // The header lets a newly started Dayfold recognise an old one on its port (see port.ts).
  app.get("/healthz", async (_req, reply) =>
    reply.header("X-Dayfold-Server", "1").type("text/plain").send("ok\n"),
  );

  if (opts.staticDir) {
    const root = path.resolve(opts.staticDir);
    const html = readFileSync(path.join(root, "index.html"), "utf8").replace(
      "</head>",
      `${LOCAL_META}</head>`,
    );
    const sendIndex = (reply: FastifyReply) =>
      reply
        .header("Content-Security-Policy", CSP)
        .header("X-Frame-Options", "DENY")
        .header("Cache-Control", "no-cache")
        .type("text/html; charset=utf-8")
        .send(html);

    app.register(fastifyStatic, {
      root,
      index: false,
      wildcard: false,
      cacheControl: false,
      setHeaders: (res, file) => {
        res.setHeader(
          "Cache-Control",
          file.includes(`${path.sep}assets${path.sep}`)
            ? "public, max-age=31536000, immutable"
            : "no-cache",
        );
        res.setHeader("Content-Security-Policy", CSP);
      },
    });
    app.get("/", async (_req, reply) => sendIndex(reply));
    // Single-page app: any other page URL gets index.html. Missing files and API paths stay 404.
    app.setNotFoundHandler((req, reply) => {
      const url = req.url.split("?")[0] ?? "/";
      const looksLikeFile = path.extname(url) !== "";
      if (req.method !== "GET" || looksLikeFile || url.startsWith(`${API_PREFIX}/`)) {
        return reply.code(404).send({ error: "Not found" });
      }
      return sendIndex(reply);
    });
  }

  return app;
}
