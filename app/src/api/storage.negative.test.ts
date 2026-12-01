import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDemoApi, mergeScan } from "./demo";
import { createWebVaultApi } from "./webVault";
import type { PlanStateDTO } from "../types";

beforeEach(() => localStorage.clear());

describe("browser plan API: negatives", () => {
  it("rejects edits to tasks that do not exist", async () => {
    const a = createDemoApi();
    await expect(a.toggleActionItem("nope", true)).rejects.toThrow("Task not found");
    await expect(
      a.updateActionItem("nope", { title: "x", priority: "low", durationMinutes: 30 }),
    ).rejects.toThrow("Task not found");
  });

  it("deleting an unknown task is harmless", async () => {
    await expect(createDemoApi().deleteActionItem("nope")).resolves.toBeUndefined();
  });

  it.each([
    "javascript:alert(1)",
    "http://teams.microsoft.com/l/x",
    "https://teams.microsoft.com.evil.com/x",
    "https://evil.com/?https://teams.microsoft.com/",
    "file:///C:/Windows/system32",
    "",
  ])("refuses to open %j", async (url) => {
    await expect(createDemoApi().openLink(url)).rejects.toThrow(/Only Microsoft Teams/);
  });

  it("opens a real Teams link in a new tab without opener access", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await createDemoApi().openLink("https://teams.microsoft.com/l/message/1");
    expect(open).toHaveBeenCalledWith(
      "https://teams.microsoft.com/l/message/1",
      "_blank",
      "noopener,noreferrer",
    );
    open.mockRestore();
  });

  it("survives localStorage.getItem throwing", async () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const state = await createDemoApi().getPlanState();
    expect(state.actionItems.length).toBeGreaterThan(0);
    spy.mockRestore();
  });

  it("returns copies, so callers cannot corrupt stored state", async () => {
    const a = createDemoApi();
    const s1 = await a.getPlanState();
    s1.actionItems.length = 0;
    expect((await a.getPlanState()).actionItems.length).toBeGreaterThan(0);
  });

  it("creates tasks with a client id and defaults", async () => {
    const a = createDemoApi();
    const t = await a.createActionItem({ id: "fixed", title: "T", originType: "thought" });
    expect(t).toMatchObject({ id: "fixed", priority: "medium", durationMinutes: 30 });
  });
});

describe("mergeScan", () => {
  const empty: PlanStateDTO = { urgentMessages: [], actionItems: [], thoughts: [] };
  const item = (id: string, over = {}) => ({
    id,
    originType: "extracted" as const,
    title: id,
    priority: "medium" as const,
    isCompleted: false,
    ...over,
  });

  it("keeps local edits to known tasks", () => {
    const prev = { ...empty, actionItems: [item("a", { title: "Edited" })] };
    const next = { ...empty, actionItems: [item("a", { title: "Original" })] };
    expect(mergeScan(prev, next, new Set()).actionItems[0]!.title).toBe("Edited");
  });

  it("completes a Teams task that no longer waits on the user, but keeps other missing tasks", () => {
    const prev = {
      ...empty,
      actionItems: [item("task:teams:1"), item("manual")],
    };
    const merged = mergeScan(prev, empty, new Set());
    expect(merged.actionItems.find((t) => t.id === "task:teams:1")!.isCompleted).toBe(true);
    expect(merged.actionItems.find((t) => t.id === "manual")!.isCompleted).toBe(false);
  });

  it("does not resurrect cleared mail and keeps thoughts", () => {
    const msg = (id: string) => ({
      id,
      sourceApp: "outlook" as const,
      senderName: "x",
      snippet: "s",
      receivedAt: 1,
    });
    const prev = { ...empty, thoughts: [item("th", { originType: "thought" as const })] };
    const next = { ...empty, urgentMessages: [msg("m1"), msg("m2")] };
    const merged = mergeScan(prev, next, new Set(["m1"]));
    expect(merged.urgentMessages.map((m) => m.id)).toEqual(["m2"]);
    expect(merged.thoughts).toHaveLength(1);
  });
});

describe("browser vault: attacks and misuse", () => {
  const strong = "a long passphrase";
  const entry = { title: "Bank", username: "u", password: "p", url: "", notes: "" };

  it("detects tampered ciphertext instead of returning garbage", async () => {
    const v = createWebVaultApi();
    await v.setup("me", strong);
    const { id } = await v.save(entry);
    const stored = JSON.parse(localStorage.getItem("dayfold.vault.v1")!);
    const ct = stored.entries[id].ct as string;
    stored.entries[id].ct = (ct[0] === "A" ? "B" : "A") + ct.slice(1);
    localStorage.setItem("dayfold.vault.v1", JSON.stringify(stored));
    await expect(v.get(id)).rejects.toThrow();
  });

  it("will not unlock with a swapped-in wrapped key from another vault", async () => {
    const v = createWebVaultApi();
    await v.setup("me", strong);
    const stored = JSON.parse(localStorage.getItem("dayfold.vault.v1")!);
    stored.wrappedKey.ct = stored.wrappedKey.ct.replace(/.$/, (c: string) =>
      c === "A" ? "B" : "A",
    );
    localStorage.setItem("dayfold.vault.v1", JSON.stringify(stored));
    await v.lock();
    await expect(v.unlock("me", strong)).rejects.toThrow(/Wrong/);
  });

  it("throttles repeated wrong passwords", async () => {
    const v = createWebVaultApi();
    await v.setup("me", strong);
    await v.lock();
    for (let i = 0; i < 5; i++) await expect(v.unlock("me", "wrong")).rejects.toThrow(/Wrong/);
    await expect(v.unlock("me", strong)).rejects.toThrow(/Too many attempts/);
  }, 60_000);

  it("rejects a wrong username even with the right password", async () => {
    const v = createWebVaultApi();
    await v.setup("me", strong);
    await v.lock();
    await expect(v.unlock("someone", strong)).rejects.toThrow(/Wrong/);
  });

  it("refuses everything while locked and before setup", async () => {
    const v = createWebVaultApi();
    await expect(v.unlock("me", strong)).rejects.toThrow(/not set up/);
    await v.setup("me", strong);
    await v.lock();
    await expect(v.list()).rejects.toThrow(/locked/);
    await expect(v.save(entry)).rejects.toThrow(/locked/);
    await expect(v.remove("x")).rejects.toThrow(/locked/);
  });

  it("validates credentials and entries", async () => {
    const v = createWebVaultApi();
    await expect(v.setup("", strong)).rejects.toThrow(/Username/);
    await expect(v.setup("x".repeat(129), strong)).rejects.toThrow(/Username/);
    await expect(v.setup("me", "password")).rejects.toThrow(/common/);
    await v.setup("me", strong);
    await expect(v.setup("me", strong)).rejects.toThrow(/already/);
    await expect(v.save({ ...entry, title: "  " })).rejects.toThrow(/Title/);
    await expect(v.save({ ...entry, notes: "x".repeat(20_001) })).rejects.toThrow(/too long/);
    await expect(v.save({ ...entry, id: "ghost" })).rejects.toThrow(/not found/);
    await expect(v.get("ghost")).rejects.toThrow(/not found/);
  });

  it("changing credentials needs the current ones and invalidates the old", async () => {
    const v = createWebVaultApi();
    await v.setup("me", strong);
    await expect(v.changeCredentials("me", "wrong", "me", "another passphrase")).rejects.toThrow(
      /Wrong/,
    );
    await expect(v.changeCredentials("me", strong, "me", "short")).rejects.toThrow(/at least 8/);
    await v.changeCredentials("me", strong, "me", "another passphrase");
    await v.lock();
    await expect(v.unlock("me", strong)).rejects.toThrow(/Wrong/);
    await v.unlock("me", "another passphrase");
  }, 60_000);

  it("uses a fresh salt and iv each time (no repeated ciphertext)", async () => {
    const v = createWebVaultApi();
    await v.setup("me", strong);
    const a = await v.save(entry);
    const b = await v.save(entry);
    const stored = JSON.parse(localStorage.getItem("dayfold.vault.v1")!);
    expect(stored.entries[a.id].iv).not.toBe(stored.entries[b.id].iv);
    expect(stored.entries[a.id].ct).not.toBe(stored.entries[b.id].ct);
  });

  it("survives corrupt vault storage as 'not set up'", async () => {
    localStorage.setItem("dayfold.vault.v1", "garbage");
    const v = createWebVaultApi();
    expect((await v.status()).initialized).toBe(false);
  });
});
