import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import { createApp, LOCAL_META, type LocalApi } from "../app.js";

const PORT = 3210;
const HOST = `localhost:${PORT}`;
const OK = { host: HOST, "x-dayfold": "1" };

function fakeApi() {
  const calls: Record<string, unknown[]> = {};
  const note = (name: string, ...args: unknown[]) => (calls[name] ??= []).push(args);
  let release: (() => void) | undefined;
  const api: LocalApi & { holdSync(): void; releaseSync(): void } = {
    sync: async (days) => {
      note("sync", days);
      if (release === undefined && holding) await new Promise<void>((r) => (release = r));
      return { urgentMessages: [], actionItems: [], thoughts: [] };
    },
    openEmail: async (id) => {
      note("openEmail", id);
      if (!/^[0-9a-f]+$/i.test(id)) throw new Error("Not an Outlook item id.");
      return { ok: true };
    },
    getSettings: () => ({ outlook: { syncDays: 7 } }),
    saveSettings: (patch) => {
      note("saveSettings", patch);
      if ((patch as { bad?: boolean }).bad) throw new Error("Sync range must be 1 to 30 days.");
      return { saved: patch };
    },
    teamsStatus: async () => ({ signedIn: false }),
    openTeamsChat: async (title: string) => ({ opened: title }),
    jiraStatus: async (check?: boolean) => ({ ready: true, checked: Boolean(check) }),
    jiraSaveToken: async (token: unknown) => {
      note("jiraSaveToken", token);
      return { saved: true };
    },
    jiraClearToken: async () => ({ saved: false }),
    mcpInfo: () => ({ built: true }),
    mcpTest: async () => ({ ok: true, tools: [] }),
    mcpStatus: async () => ({ supported: true, connections: [] }),
    holdSync: () => (holding = true),
    releaseSync: () => {
      holding = false;
      release?.();
      release = undefined;
    },
  };
  let holding = false;
  return { api, calls };
}

describe("local server", () => {
  let app: FastifyInstance;
  let api: ReturnType<typeof fakeApi>["api"];
  let calls: ReturnType<typeof fakeApi>["calls"];
  let dist: string;

  before(async () => {
    dist = mkdtempSync(path.join(tmpdir(), "dayfold-dist-"));
    mkdirSync(path.join(dist, "assets"));
    writeFileSync(
      path.join(dist, "index.html"),
      "<html><head><title>Dayfold</title></head><body>app</body></html>",
    );
    writeFileSync(path.join(dist, "assets", "app-abc123.js"), "console.log(1)");
    writeFileSync(path.join(dist, "favicon.png"), "png");
    writeFileSync(path.join(dist, "..", "dayfold-secret.txt"), "TOP SECRET");
    ({ api, calls } = fakeApi());
    app = createApp({ api, port: PORT, staticDir: dist });
    await app.ready();
  });
  after(() => app.close());

  describe("who may talk to it", () => {
    it("refuses a wrong Host header (DNS rebinding)", async () => {
      for (const host of [
        "evil.example",
        "localhost.evil.example:3210",
        "localhost:9999",
        "127.0.0.1.nip.io:3210",
        "",
      ]) {
        const r = await app.inject({ url: "/healthz", headers: { host } });
        assert.equal(r.statusCode, 403, `host ${JSON.stringify(host)}`);
      }
    });
    it("accepts the three loopback names", async () => {
      for (const host of [
        `localhost:${PORT}`,
        `127.0.0.1:${PORT}`,
        `[::1]:${PORT}`,
        `LOCALHOST:${PORT}`,
      ]) {
        assert.equal(
          (await app.inject({ url: "/healthz", headers: { host } })).statusCode,
          200,
          host,
        );
      }
    });
    it("API needs the X-Dayfold header", async () => {
      const r = await app.inject({ url: "/__dayfold/settings", headers: { host: HOST } });
      assert.equal(r.statusCode, 403);
    });
    it("API refuses a foreign Origin even with the header", async () => {
      for (const origin of [
        "https://evil.example",
        "http://localhost:3211",
        "http://localhost.evil.example:3210",
        "null",
      ]) {
        const r = await app.inject({ url: "/__dayfold/settings", headers: { ...OK, origin } });
        assert.equal(r.statusCode, 403, origin);
      }
    });
    it("a cross-site plain-text post is refused before any work happens", async () => {
      const before = (calls.saveSettings ?? []).length;
      const r = await app.inject({
        method: "POST",
        url: "/__dayfold/settings",
        headers: { host: HOST, origin: "https://evil.example", "content-type": "text/plain" },
        payload: '{"x":1}',
      });
      assert.equal(r.statusCode, 403);
      assert.equal((calls.saveSettings ?? []).length, before);
    });
    it("allows its own origin and header-only local tools", async () => {
      for (const origin of [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`, undefined]) {
        const r = await app.inject({
          url: "/__dayfold/settings",
          headers: { ...OK, ...(origin ? { origin } : {}) },
        });
        assert.equal(r.statusCode, 200);
        assert.equal(r.headers["cache-control"], "no-store");
      }
    });
  });

  describe("routes", () => {
    it("passes settings and Teams calls through", async () => {
      assert.deepEqual((await app.inject({ url: "/__dayfold/settings", headers: OK })).json(), {
        outlook: { syncDays: 7 },
      });
      const saved = await app.inject({
        method: "POST",
        url: "/__dayfold/settings",
        headers: OK,
        payload: { profile: { displayName: "R" } },
      });
      assert.deepEqual(saved.json(), { saved: { profile: { displayName: "R" } } });
      assert.deepEqual((await app.inject({ url: "/__dayfold/teams/status", headers: OK })).json(), {
        signedIn: false,
      });
      assert.deepEqual(
        (
          await app.inject({
            method: "POST",
            url: "/__dayfold/teams/open",
            headers: OK,
            payload: { title: "Lee, Sam" },
          })
        ).json(),
        { opened: "Lee, Sam" },
      );
      assert.equal(
        (
          await app.inject({
            method: "POST",
            url: "/__dayfold/teams/open",
            headers: { ...OK, Origin: "https://evil.example" },
            payload: { title: "x" },
          })
        ).statusCode,
        403,
      );
      assert.deepEqual((await app.inject({ url: "/__dayfold/mcp", headers: OK })).json(), {
        built: true,
      });
      assert.equal(
        (
          await app.inject({ method: "POST", url: "/__dayfold/mcp/test", headers: OK, payload: {} })
        ).json().ok,
        true,
      );
    });
    it("Jira: status, test, saving the token, and refusing foreign requests", async () => {
      const post = (url: string, payload: unknown, headers: Record<string, string> = OK) =>
        app.inject({
          method: "POST",
          url: "/__dayfold" + url,
          headers,
          payload: payload as object,
        });
      assert.deepEqual((await app.inject({ url: "/__dayfold/jira/status", headers: OK })).json(), {
        ready: true,
        checked: false,
      });
      assert.deepEqual((await post("/jira/test", {})).json(), { ready: true, checked: true });
      const res = await post("/jira/token", { token: "abc-123-token" });
      assert.deepEqual(res.json(), { saved: true });
      assert.ok(!res.body.includes("abc-123-token"), "the token is never sent back");
      assert.deepEqual(calls.jiraSaveToken, [["abc-123-token"]]);
      assert.deepEqual((await post("/jira/token/clear", {})).json(), { saved: false });
      const foreign = await post(
        "/jira/token",
        { token: "evil-token-12345" },
        { ...OK, Origin: "https://evil.example" },
      );
      assert.equal(foreign.statusCode, 403);
      assert.equal((await post("/jira/token", { token: "x" }, { host: HOST })).statusCode, 403);
      assert.equal(calls.jiraSaveToken?.length, 1);
    });
    it("sync forwards a numeric day count and ignores anything else", async () => {
      await app.inject({
        method: "POST",
        url: "/__dayfold/sync",
        headers: OK,
        payload: { days: 14 },
      });
      await app.inject({
        method: "POST",
        url: "/__dayfold/sync",
        headers: OK,
        payload: { days: "14; calc" },
      });
      await app.inject({ method: "POST", url: "/__dayfold/sync", headers: OK, payload: {} });
      const days = calls.sync!.map((c) => (c as unknown[])[0]);
      assert.deepEqual(days.slice(-3), [14, undefined, undefined]);
    });
    it("open-email passes the id as a string and reports the helper's refusal", async () => {
      const ok = await app.inject({
        method: "POST",
        url: "/__dayfold/open-email",
        headers: OK,
        payload: { entryId: "00AB12" },
      });
      assert.equal(ok.statusCode, 200);
      const bad = await app.inject({
        method: "POST",
        url: "/__dayfold/open-email",
        headers: OK,
        payload: { entryId: "abc; calc.exe" },
      });
      assert.equal(bad.statusCode, 400);
      assert.equal(bad.json().error, "Not an Outlook item id.");
      const missing = await app.inject({
        method: "POST",
        url: "/__dayfold/open-email",
        headers: OK,
        payload: {},
      });
      assert.equal(missing.statusCode, 400);
      const weird = await app.inject({
        method: "POST",
        url: "/__dayfold/open-email",
        headers: OK,
        payload: { entryId: { toString: 1 } },
      });
      assert.equal(weird.statusCode, 400);
    });
    it("two overlapping syncs run one scan", async () => {
      const before = calls.sync!.length;
      api.holdSync();
      const a = app.inject({ method: "POST", url: "/__dayfold/sync", headers: OK, payload: {} });
      const b = app.inject({ method: "POST", url: "/__dayfold/sync", headers: OK, payload: {} });
      await new Promise((r) => setTimeout(r, 50));
      api.releaseSync();
      const [ra, rb] = await Promise.all([a, b]);
      assert.equal(ra.statusCode, 200);
      assert.equal(rb.statusCode, 200);
      assert.equal(calls.sync!.length - before, 1);
    });
  });

  describe("bad requests", () => {
    it("turns a helper error into a 400 with its message", async () => {
      const r = await app.inject({
        method: "POST",
        url: "/__dayfold/settings",
        headers: OK,
        payload: { bad: true },
      });
      assert.equal(r.statusCode, 400);
      assert.equal(r.json().error, "Sync range must be 1 to 30 days.");
    });
    it("rejects invalid JSON", async () => {
      const r = await app.inject({
        method: "POST",
        url: "/__dayfold/settings",
        headers: { ...OK, "content-type": "application/json" },
        payload: "{bad",
      });
      assert.equal(r.statusCode, 400);
      assert.equal(r.json().error, "Invalid JSON");
    });
    it("rejects bodies over 64 KB", async () => {
      const r = await app.inject({
        method: "POST",
        url: "/__dayfold/settings",
        headers: { ...OK, "content-type": "application/json" },
        payload: JSON.stringify({ x: "a".repeat(70_000) }),
      });
      assert.equal(r.statusCode, 413);
      assert.equal(r.json().error, "Request too large");
    });
    it("rejects non-JSON content types", async () => {
      const r = await app.inject({
        method: "POST",
        url: "/__dayfold/settings",
        headers: { ...OK, "content-type": "text/plain" },
        payload: "x",
      });
      assert.equal(r.statusCode, 415);
    });
    it("answers an unknown API path with JSON 404", async () => {
      const r = await app.inject({ url: "/__dayfold/nope", headers: OK });
      assert.equal(r.statusCode, 404);
      assert.equal(r.json().error, "Unknown endpoint");
    });
    it("does not allow other methods", async () => {
      assert.equal(
        (await app.inject({ method: "DELETE", url: "/__dayfold/settings", headers: OK }))
          .statusCode,
        404,
      );
      assert.equal(
        (await app.inject({ method: "POST", url: "/healthz", headers: { host: HOST } })).statusCode,
        404,
      );
    });
  });

  describe("web app", () => {
    it("serves index.html with the local-server marker and the strict policy", async () => {
      const r = await app.inject({ url: "/", headers: { host: HOST } });
      assert.equal(r.statusCode, 200);
      assert.ok(r.body.includes(LOCAL_META));
      assert.match(r.headers["content-security-policy"] as string, /script-src 'self'/);
      assert.doesNotMatch(r.headers["content-security-policy"] as string, /unsafe-eval/);
      assert.equal(r.headers["x-frame-options"], "DENY");
      assert.equal(r.headers["cache-control"], "no-cache");
      assert.equal(r.headers["x-content-type-options"], "nosniff");
    });
    it("caches hashed assets for a year and everything else not at all", async () => {
      const a = await app.inject({ url: "/assets/app-abc123.js", headers: { host: HOST } });
      assert.equal(a.statusCode, 200);
      assert.match(a.headers["cache-control"] as string, /immutable/);
      const f = await app.inject({ url: "/favicon.png", headers: { host: HOST } });
      assert.equal(f.statusCode, 200);
      assert.equal(f.headers["cache-control"], "no-cache");
    });
    it("gives deep links to the single-page app but 404 to missing files", async () => {
      const deep = await app.inject({ url: "/projects/42?tab=x", headers: { host: HOST } });
      assert.equal(deep.statusCode, 200);
      assert.ok(deep.body.includes(LOCAL_META));
      assert.equal(
        (await app.inject({ url: "/missing.js", headers: { host: HOST } })).statusCode,
        404,
      );
      assert.equal(
        (await app.inject({ url: "/assets/gone.css", headers: { host: HOST } })).statusCode,
        404,
      );
      assert.equal(
        (
          await app.inject({
            method: "POST",
            url: "/anything",
            headers: { host: HOST },
            payload: "{}",
          })
        ).statusCode,
        404,
      );
    });
    it("does not serve files outside the app folder", async () => {
      for (const url of [
        "/../dayfold-secret.txt",
        "/%2e%2e/dayfold-secret.txt",
        "/assets/..%2f..%2fdayfold-secret.txt",
        "/..%5cdayfold-secret.txt",
        "/%00",
        "/assets/%2e%2e/%2e%2e/dayfold-secret.txt",
      ]) {
        const r = await app.inject({ url, headers: { host: HOST } });
        assert.ok(!r.body.includes("TOP SECRET"), url);
        assert.ok([200, 400, 403, 404].includes(r.statusCode), `${url} -> ${r.statusCode}`);
        if (r.statusCode === 200)
          assert.ok(r.body.includes(LOCAL_META), `${url} must be the app shell, not a file`);
      }
    });
    it("answers HEAD and health checks", async () => {
      assert.equal(
        (await app.inject({ method: "HEAD", url: "/", headers: { host: HOST } })).statusCode,
        200,
      );
      assert.equal((await app.inject({ url: "/healthz", headers: { host: HOST } })).body, "ok\n");
    });
  });

  it("without a web app folder it serves only the API", async () => {
    const apiOnly = createApp({ api, port: PORT });
    const root = await apiOnly.inject({ url: "/", headers: { host: HOST } });
    assert.equal(root.statusCode, 404);
    assert.equal(
      (await apiOnly.inject({ url: "/__dayfold/settings", headers: OK })).statusCode,
      200,
    );
    await apiOnly.close();
  });
});
