import { test } from "node:test";
import assert from "node:assert/strict";
import { createBackend } from "../platform.js";
import { WindowsOutlookBackend, type Exec } from "../windows.js";

test("non-Windows platforms report a clear error", async () => {
  await assert.rejects(createBackend("linux").listUnread(5, 100), /Windows .* only/);
});

test("caller values go through env vars, never the script", async () => {
  let seen: { args: string[]; env: NodeJS.ProcessEnv } | undefined;
  const exec: Exec = async (_f, args, opts) => {
    seen = { args, env: opts.env };
    return { stdout: "[]", stderr: "" };
  };
  const evil = `'; Remove-Item C:\\ -Recurse; '`;
  const out = await new WindowsOutlookBackend(exec).search(evil, 3, 50);
  assert.deepEqual(out, []);
  assert.equal(seen!.env.DAYFOLD_ACTION, "search");
  assert.equal(seen!.env.DAYFOLD_QUERY, evil);
  const script = Buffer.from(seen!.args.at(-1)!, "base64").toString("utf16le");
  assert.ok(!script.includes("Remove-Item"));
});

test("unreadable output becomes a backend error", async () => {
  const exec: Exec = async () => ({ stdout: "not json", stderr: "" });
  await assert.rejects(new WindowsOutlookBackend(exec).listUnread(1, 10), /unreadable/);
});
