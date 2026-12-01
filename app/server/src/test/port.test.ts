import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { claimPort, isDayfold, listenerOf } from "../port.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const appModule = pathToFileURL(path.join(here, "..", "app.js")).href;
const children: ChildProcess[] = [];

/** A port nothing is using right now. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
}

function start(code: string): Promise<ChildProcess> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", code], {
      stdio: ["ignore", "pipe", "inherit"],
      windowsHide: true,
    });
    children.push(child);
    child.on("error", reject);
    child.on("exit", (c) => reject(new Error(`child exited early (${c})`)));
    child.stdout!.on("data", (d) => String(d).includes("ready") && resolve(child));
    setTimeout(() => reject(new Error("child did not start")), 10_000);
  });
}

/** A real Dayfold server in another process. */
const dayfoldChild = (port: number) =>
  start(`
    import { createApp } from ${JSON.stringify(appModule)};
    const api = { sync: async () => ({}), openEmail: async () => ({}), getSettings: () => ({}), saveSettings: () => ({}),
      teamsStatus: async () => ({}), openTeamsChat: async () => ({}), jiraStatus: async () => ({}), jiraSaveToken: async () => ({}), jiraClearToken: async () => ({}), mcpInfo: () => ({}), mcpTest: async () => ({}), mcpStatus: async () => ({}) };
    const app = createApp({ api, port: ${port} });
    await app.listen({ host: "127.0.0.1", port: ${port} });
    console.log("ready");
  `);

/** Some other program: a plain TCP listener that is not Dayfold. */
const foreignChild = (port: number) =>
  start(`
    import net from "node:net";
    net.createServer((s) => s.end("HTTP/1.1 200 OK\\r\\nContent-Length: 2\\r\\n\\r\\nhi")).listen(${port}, "127.0.0.1", () => console.log("ready"));
  `);

const alive = (c: ChildProcess) => {
  try {
    process.kill(c.pid!, 0);
    return true;
  } catch {
    return false;
  }
};

after(() => {
  for (const c of children) {
    c.removeAllListeners("exit");
    c.kill();
  }
});

describe("claiming the fixed port", () => {
  it("does nothing when the port is free", async () => {
    const port = await freePort();
    assert.equal(listenerOf(port), undefined);
    assert.deepEqual(await claimPort(port), { ok: true });
  });

  it("finds the process that holds a port", async () => {
    const port = await freePort();
    const child = await foreignChild(port);
    const owner = listenerOf(port);
    assert.equal(owner?.pid, child.pid);
    assert.match(owner!.name, /node/i);
  });

  it("recognises Dayfold servers and nothing else", async () => {
    const dp = await freePort();
    const fp = await freePort();
    await dayfoldChild(dp);
    await foreignChild(fp);
    assert.equal(await isDayfold(dp), true);
    assert.equal(await isDayfold(fp), false);
    assert.equal(await isDayfold(await freePort()), false);
  });

  it("stops an old Dayfold server so the new one can use the port", async () => {
    const port = await freePort();
    const old = await dayfoldChild(port);
    const claim = await claimPort(port);
    assert.equal(claim.ok, true);
    assert.equal(claim.ok && claim.killed?.pid, old.pid);
    assert.equal(alive(old), false);
    assert.equal(listenerOf(port), undefined);
  });

  it("leaves another program alone, and says which one it is", async () => {
    const port = await freePort();
    const other = await foreignChild(port);
    const claim = await claimPort(port);
    assert.equal(claim.ok, false);
    assert.match(!claim.ok ? claim.reason : "", /not Dayfold/);
    assert.match(!claim.ok ? claim.reason : "", /--force/);
    assert.equal(alive(other), true);
    assert.equal(listenerOf(port)?.pid, other.pid);
  });

  it("stops another program only when forced", async () => {
    const port = await freePort();
    const other = await foreignChild(port);
    const claim = await claimPort(port, { force: true });
    assert.equal(claim.ok, true);
    assert.equal(alive(other), false);
  });

  it("never kills itself", async () => {
    const port = await freePort();
    const s = net.createServer();
    await new Promise<void>((r) => s.listen(port, "127.0.0.1", r));
    const claim = await claimPort(port, { force: true });
    assert.equal(claim.ok, false);
    assert.equal(alive({ pid: process.pid } as ChildProcess), true);
    s.close();
  });
});
